import type { FormatId, Resize, VariantSpec } from './formats'
import type { DiffResult, EncodeResult, ProbeResult, WorkerRequest, WorkerResponse, WorkerResult } from './worker/protocol'

export { PATCH_SIZE } from './worker/protocol'
export type { DiffResult, EncodeResult, PatchRect, ProbeResult } from './worker/protocol'

export interface JobOptions {
  /** Higher runs first; FIFO within a priority. Asked whenever a worker is free, so it may change while queued. */
  priority?: () => number
  /**
   * Pixels the job works on. Encoding and scoring take up to 120 bytes for each, so large images share fewer workers.
   * null: not known yet. The job then waits until another job's answer has told.
   */
  area?: () => number | null
  /** Queued jobs are dropped; running jobs stop before their next encode. Both reject with AbortError. */
  signal?: AbortSignal
  /** Called once when the job is dispatched to a worker (queued → running). Never called for jobs aborted while queued. */
  onStart?: () => void
}

type JobRequest = { kind: 'probe' } | { kind: 'encode'; spec: VariantSpec } | { kind: 'diff'; encoded: Blob }

/** The pixels a job works on: one image at one size. */
export interface JobSource {
  imageId: string
  source: Blob
  resize: Resize
}

interface Job {
  id: number
  request: JobRequest
  from: JobSource
  /** Identifies `from`: jobs with the same pixels share a worker's decoded image. */
  pixels: string
  priority: () => number
  area: () => number | null
  settled: boolean
  onStart?: () => void
  resolve(value: WorkerResult): void
  reject(reason: unknown): void
  cleanup(): void
}

interface Slot {
  worker: Worker
  job: Job | null
  /** The pixels the worker has (or is about to have) decoded. */
  pixels: string | null
  /** Formats it has measured on those pixels: another goal for one of them starts from what it knows. */
  measured: Set<FormatId>
  /** The most pixels it has worked on: wasm memory grows to fit and only ends with the worker. */
  area: number
}

/** A phone, a tablet or a small computer. Brave makes its memory figure up, and a laptop with a touch screen is a laptop. */
const isSmall = () =>
  typeof matchMedia === 'function' &&
  (matchMedia('(hover: none) and (pointer: coarse)').matches || (!('brave' in navigator) && ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) < 8))
/** Pixels all workers may hold together; each takes up to 120 bytes at its peak. On small devices a 12 MP photo is worked on by one worker at a time. */
const MAX_AREA = isSmall() ? 16e6 : 48e6
/** Workers with nothing to do are ended after this, which gives their memory back. */
const IDLE_MS = 20_000

const abortError = () => new DOMException('The operation was aborted.', 'AbortError')

function defaultSize(): number {
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4
  return Math.min(8, Math.max(1, cores - 1))
}

/**
 * Pool of codec workers (single-threaded wasm each). Workers spawn lazily, decode sources themselves,
 * and keep one decoded image cached; the scheduler routes jobs to a worker already holding that image.
 */
export class CodecPool {
  readonly size: number
  onActivity?: (busyWorkers: number, queued: number) => void

  #slots: Slot[] = []
  /** In submission order. */
  #queue: Job[] = []
  #nextId = 1
  #disposed = false
  #pumping = false
  #idleTimer: ReturnType<typeof setTimeout> | undefined

  constructor(size?: number) {
    this.size = Math.max(1, Math.floor(size ?? defaultSize()))
  }

  probe(from: JobSource, opts?: JobOptions): Promise<ProbeResult> {
    return this.#submit({ kind: 'probe' }, from, opts) as Promise<ProbeResult>
  }

  encode(from: JobSource, spec: VariantSpec, opts?: JobOptions): Promise<EncodeResult> {
    return this.#submit({ kind: 'encode', spec }, from, opts) as Promise<EncodeResult>
  }

  /** Heat map of an encoded result against the reference pixels. */
  diff(from: JobSource, encoded: Blob, opts?: JobOptions): Promise<DiffResult> {
    return this.#submit({ kind: 'diff', encoded }, from, opts) as Promise<DiffResult>
  }

  dispose(): void {
    if (this.#disposed) return
    this.#disposed = true
    const pending = [...this.#queue, ...this.#slots.flatMap((s) => (s.job ? [s.job] : []))]
    for (const slot of this.#slots) slot.worker.terminate()
    this.#slots = []
    this.#queue = []
    for (const job of pending) this.#settle(job, () => job.reject(abortError()))
    this.#notify()
  }

  #submit(request: JobRequest, from: JobSource, opts?: JobOptions): Promise<WorkerResult> {
    const signal = opts?.signal
    if (this.#disposed) return Promise.reject(abortError())
    if (signal?.aborted) return Promise.reject(abortError())

    const { promise, resolve, reject } = Promise.withResolvers<WorkerResult>()
    const onAbort = () => {
      const index = this.#queue.indexOf(job)
      if (index !== -1) {
        this.#queue.splice(index, 1)
        this.#notify()
      }
      // A running job keeps its worker busy until it answers (after the encode at hand); the answer is then ignored.
      this.#slots.find((slot) => slot.job === job)?.worker.postMessage({ id: job.id, kind: 'cancel' } satisfies WorkerRequest)
      this.#settle(job, () => reject(abortError()))
    }
    const job: Job = {
      id: this.#nextId++,
      request,
      from,
      pixels: `${from.imageId}|${JSON.stringify(from.resize)}`,
      priority: opts?.priority ?? (() => 0),
      area: request.kind === 'probe' ? () => 0 : (opts?.area ?? (() => 0)),
      settled: false,
      onStart: opts?.onStart,
      resolve,
      reject,
      cleanup: () => signal?.removeEventListener('abort', onAbort),
    }
    signal?.addEventListener('abort', onAbort, { once: true })

    this.#queue.push(job)
    // Jobs submitted together are ranked together: starting each at once would hand the workers to whichever came first.
    this.#pumpSoon()
    return promise
  }

  #pumpSoon(): void {
    if (this.#pumping) return
    this.#pumping = true
    queueMicrotask(() => {
      this.#pumping = false
      this.#pump()
    })
  }

  #settle(job: Job, finish: () => void): void {
    if (job.settled) return
    job.settled = true
    job.cleanup()
    finish()
  }

  #pump(): void {
    const started: Job[] = []
    while (this.#queue.length > 0) {
      const pick = this.#pick()
      if (!pick) break
      const [slot, job] = pick
      if (!this.#makeRoom(slot, job.area()!)) break
      this.#queue.splice(this.#queue.indexOf(job), 1)
      slot.job = job
      if (slot.pixels !== job.pixels) slot.measured.clear()
      slot.pixels = job.pixels
      if (job.request.kind === 'encode') slot.measured.add(job.request.spec.format)
      slot.worker.postMessage({ id: job.id, ...job.from, ...job.request } satisfies WorkerRequest)
      started.push(job)
    }
    this.#notify()
    // Callbacks run after scheduling state is consistent, so they may re-enter the pool (abort, submit).
    for (const job of started) {
      if (job.settled || !job.onStart) continue
      try {
        job.onStart()
      } catch (err) {
        reportError(err)
      }
    }
  }

  /** Whether a worker may take on that many pixels now. Ends idle workers whose memory it needs. */
  #makeRoom(slot: Slot, area: number): boolean {
    const grown = Math.max(slot.area, area)
    const others = this.#slots.filter((s) => s !== slot)
    const total = (slots: Slot[]) => slots.reduce((sum, s) => sum + s.area, grown)
    const busy = others.filter((s) => s.job !== null)
    // An image over the limit still runs, alone.
    if (busy.some((s) => s.area > 0) && total(busy) > MAX_AREA) return false
    const idle = others.filter((s) => s.job === null).sort((a, b) => a.area - b.area)
    while (idle.length > 0 && total([...busy, ...idle]) > MAX_AREA) this.#retire(idle.pop()!)
    slot.area = grown
    return true
  }

  /** Choose the next (worker, job) pair among top-priority jobs, or null when no worker can take one. */
  #pick(): [Slot, Job] | null {
    const idle = this.#slots.filter((slot) => slot.job === null)
    if (idle.length === 0 && this.#slots.length >= this.size) return null
    const ready = this.#queue.filter((job) => job.area() !== null)
    if (ready.length === 0) return null
    const priorities = ready.map((job) => job.priority())
    const top = priorities.reduce((a, b) => Math.max(a, b))
    const candidates = ready.filter((_, i) => priorities[i] === top)

    const measures = (slot: Slot, { pixels, request }: Job) =>
      slot.pixels === pixels && request.kind === 'encode' && slot.measured.has(request.spec.format)
    /** A busy worker knows this format on these pixels: the job is quicker there, once it is free. */
    const betterElsewhere = (job: Job) => this.#slots.some((slot) => slot.job !== null && measures(slot, job))

    // 1. An idle worker already holding the pixels, best of all one that has measured the same format on them.
    const holding = candidates.flatMap((job) => idle.filter((s) => s.pixels === job.pixels).map((slot): [Slot, Job] => [slot, job]))
    if (holding.length > 0) {
      return holding.find(([slot, job]) => measures(slot, job)) ?? holding.find(([, job]) => !betterElsewhere(job)) ?? holding[0]
    }

    // 2. Prefer an image no worker holds (spreads distinct images, avoids duplicate decodes);
    //    otherwise duplicate a busy worker's image to keep cores busy.
    const held = new Set(this.#slots.map((s) => s.pixels))
    const job = candidates.find((j) => !held.has(j.pixels)) ?? candidates.find((j) => !betterElsewhere(j)) ?? candidates[0]

    // 3. Prefer a worker whose cached image no queued job needs, then a fresh worker, then any idle one.
    const needed = new Set(this.#queue.map((j) => j.pixels))
    const slot =
      idle.find((s) => s.pixels === null || !needed.has(s.pixels)) ??
      (this.#slots.length < this.size ? this.#spawn() : idle[0])
    return slot ? [slot, job] : null
  }

  #spawn(): Slot {
    const worker = new Worker(new URL('./worker/codec.worker.ts', import.meta.url), {
      type: 'module',
      name: `rast-codec-${this.#slots.length + 1}`,
    })
    const slot: Slot = { worker, job: null, pixels: null, measured: new Set(), area: 0 }
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => this.#onMessage(slot, event.data)
    worker.onerror = (event) => {
      event.preventDefault()
      const error = new Error(event.message ? `Its worker stopped: ${event.message}` : 'This page is older than the app. Reload it: your images come back.')
      error.name = 'WorkerError'
      this.#crash(slot, error)
    }
    worker.onmessageerror = () => this.#crash(slot, new Error('Codec worker sent an unreadable message'))
    this.#slots.push(slot)
    return slot
  }

  #onMessage(slot: Slot, response: WorkerResponse): void {
    const job = slot.job
    if (!job || job.id !== response.id) return
    slot.job = null
    if (response.ok) {
      this.#settle(job, () => job.resolve(response.result))
    } else {
      const error = new Error(response.error.message)
      error.name = response.error.name
      this.#settle(job, () => job.reject(error))
      // A wasm trap (OOM, unreachable) can leave an Emscripten module unusable: recycle the worker.
      if (response.error.name === 'RuntimeError') this.#retire(slot)
    }
    this.#pump()
    // Once more after the caller has seen the answer: it may be the size that other jobs wait for.
    this.#pumpSoon()
  }

  #crash(slot: Slot, error: Error): void {
    const job = slot.job
    this.#retire(slot)
    if (job) this.#settle(job, () => job.reject(error))
    this.#pump()
  }

  /** Terminate and forget a worker; a replacement is spawned lazily by the next pump. */
  #retire(slot: Slot): void {
    slot.worker.terminate()
    slot.job = null
    const index = this.#slots.indexOf(slot)
    if (index !== -1) this.#slots.splice(index, 1)
  }

  #notify(): void {
    const busy = this.#slots.filter((s) => s.job !== null).length
    clearTimeout(this.#idleTimer)
    if (busy === 0 && this.#queue.length === 0) {
      this.#idleTimer = setTimeout(() => {
        for (const slot of [...this.#slots]) this.#retire(slot)
      }, IDLE_MS)
    }
    this.onActivity?.(busy, this.#queue.length)
  }
}
