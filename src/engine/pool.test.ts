import { afterAll, expect, jest, test } from 'bun:test'
import type { JobSource } from './pool'
import type { FormatId, LookId } from './formats'
import type { WorkerRequest } from './worker/protocol'

/** Workers that answer when told to. */
const workers: FakeWorker[] = []
class FakeWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null
  received: WorkerRequest[] = []
  constructor() {
    workers.push(this)
  }
  postMessage(message: WorkerRequest) {
    this.received.push(message)
  }
  answer() {
    this.onmessage!({ data: { id: this.last.id, ok: true, result: {} } })
  }
  get last() {
    return this.received.at(-1)!
  }
  ended = false
  terminate() {
    this.ended = true
  }
}
const RealWorker = globalThis.Worker
globalThis.Worker = FakeWorker as unknown as typeof Worker
afterAll(() => {
  globalThis.Worker = RealWorker
})

// The query gives this file its own copy: session.test.ts replaces the module itself for the whole process.
const path = './pool?own'
const { CodecPool } = (await import(path)) as typeof import('./pool')

const from = (imageId: string, maxEdge?: number): JobSource => ({ imageId, source: new Blob(), resize: maxEdge ? { maxEdge } : null })
const spec = (format: FormatId, look: LookId) => ({ format, goal: { kind: 'look' as const, look } })
const doing = (w: FakeWorker) => (w.last.kind === 'encode' ? `${w.last.imageId} ${w.last.spec.format}` : w.last.kind)

/** Jobs submitted together are handed out together, right after. */
const handedOut = () => Promise.resolve()

function pool(size: number) {
  workers.length = 0
  return new CodecPool(size)
}

test('a worker takes the other looks of the format it has measured before other formats of the image', async () => {
  const p = pool(2)
  for (const format of ['avif', 'webp'] as const) p.encode(from('a'), spec(format, 'stare'), { priority: () => 10 })
  for (const format of ['avif', 'webp'] as const) p.encode(from('a'), spec(format, 'glance'), { priority: () => 5 })
  await handedOut()
  expect(workers.map(doing)).toEqual(['a avif', 'a webp'])
  workers[1].answer()
  expect(doing(workers[1])).toBe('a webp')
  workers[0].answer()
  expect(doing(workers[0])).toBe('a avif')
})

test('a spare worker takes a format nobody has measured yet', async () => {
  const p = pool(2)
  p.encode(from('a'), spec('avif', 'stare'), { priority: () => 10 })
  p.encode(from('a'), spec('avif', 'glance'))
  p.encode(from('a'), spec('webp', 'stare'))
  await handedOut()
  expect(workers.map(doing)).toEqual(['a avif', 'a webp'])
})

test('the same image at another size is not the same pixels', async () => {
  const p = pool(1)
  p.encode(from('a'), spec('avif', 'stare'))
  p.encode(from('a', 960), spec('avif', 'stare'))
  p.encode(from('a'), spec('webp', 'stare'))
  await handedOut()
  workers[0].answer()
  expect(workers[0].last).toMatchObject({ resize: null, spec: { format: 'webp' } })
})

test('priorities are asked when a worker is free, and rank jobs that were submitted together', async () => {
  const p = pool(1)
  let selected = 'b'
  for (const id of ['a', 'b', 'c']) p.encode(from(id), spec('avif', 'stare'), { priority: () => (selected === id ? 1 : 0) })
  await handedOut()
  expect(doing(workers[0])).toBe('b avif')
  selected = 'c'
  workers[0].answer()
  expect(doing(workers[0])).toBe('c avif')
})

test('aborting: a queued job never starts, a running one is told to stop and its worker stays busy until it answers', async () => {
  const p = pool(1)
  const running = new AbortController()
  const queued = new AbortController()
  const jobs = [running, queued].map(({ signal }) => p.encode(from('a'), spec('avif', 'stare'), { signal }))
  p.probe(from('b'))
  await handedOut()
  queued.abort()
  running.abort()
  for (const result of await Promise.allSettled(jobs)) expect(result).toMatchObject({ status: 'rejected', reason: { name: 'AbortError' } })
  const [worker] = workers
  const [first] = worker.received
  expect(worker.received.slice(1)).toEqual([{ id: first.id, kind: 'cancel' }])
  worker.onmessage!({ data: { id: first.id, ok: false, error: { name: 'AbortError', message: '' } } })
  expect(worker.last.kind).toBe('probe')
})

test('large images share fewer workers, and an idle worker makes room for them', async () => {
  const p = pool(4)
  const area = (n: number) => ({ area: () => n * 1e6 })
  p.encode(from('small'), spec('avif', 'stare'), area(10))
  await handedOut()
  workers[0].answer()
  for (const id of ['a', 'b', 'c']) p.encode(from(id), spec('avif', 'stare'), area(24))
  await handedOut()
  // Two of 24 fill the 48 megapixels; the worker that kept the small image had to go.
  const running = () => workers.filter((w) => !w.ended && w.received.length > 0).map(doing)
  expect(running()).toEqual(['a avif', 'b avif'])
  workers.find((w) => !w.ended)!.answer()
  expect(running()).toEqual(['c avif', 'b avif'])
})

test('an image whose size is not known yet waits for its probe, then shares the limit like any other', async () => {
  const p = pool(4)
  let area: number | null = null
  void p.probe(from('a')).then(() => (area = 24e6))
  for (const format of ['jpeg', 'webp', 'avif'] as const) p.encode(from('a'), spec(format, 'stare'), { area: () => area })
  await handedOut()
  expect(workers.map(doing)).toEqual(['probe'])
  workers[0].answer()
  await Bun.sleep(0)
  expect(workers.filter((w) => w.received.length > 0).map(doing)).toEqual(['a jpeg', 'a webp'])
})

test('an image over the limit still runs, alone', async () => {
  const p = pool(2)
  for (const id of ['a', 'b']) p.encode(from(id), spec('avif', 'stare'), { area: () => 100e6 })
  await handedOut()
  expect(workers.filter((w) => w.received.length > 0).map(doing)).toEqual(['a avif'])
})

test('workers end once there has been nothing to do for a while', async () => {
  jest.useFakeTimers()
  try {
    const p = pool(1)
    p.encode(from('a'), spec('avif', 'stare'))
    await handedOut()
    jest.advanceTimersByTime(60_000)
    expect(workers[0].ended).toBe(false)
    workers[0].answer()
    jest.advanceTimersByTime(60_000)
    expect(workers[0].ended).toBe(true)
  } finally {
    jest.useRealTimers()
  }
})
