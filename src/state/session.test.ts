import { afterAll, beforeEach, describe, expect, mock, test } from 'bun:test'
import { variantKey, type FormatId, type Goal, type VariantSpec } from '../engine/formats'
import type { JobOptions, JobSource } from '../engine/pool'
import type { EncodeResult, ProbeResult } from '../engine/worker/protocol'
import { usePro } from '../pro/pro'
import { SHOP } from '../pro/shop'
import type { SavedImage, SavedProbe, SavedSession, SavedVariant } from './persist'
import type { ImageEntry, Variant } from './types'

// The session talks to IndexedDB and to codec workers. Both are replaced here, and bun's mock.module applies
// to the whole test process: no other test file may rely on the real persist or pool modules.
const saved = Promise.withResolvers<SavedSession | null>()
const savedImages: SavedImage[] = []
const savedVariants: SavedVariant[] = []
const deletedKeys: string[] = []
const deletedImages: string[] = []
mock.module('./persist', () => ({
  loadSaved: () => saved.promise,
  saveImage: async (image: SavedImage) => {
    savedImages.push(image)
  },
  saveMeta: async () => {},
  saveVariant: async (variant: SavedVariant) => {
    savedVariants.push(variant)
  },
  deleteImage: async (id: string) => {
    deletedImages.push(id)
  },
  deleteVariants: async (_id: string, keys: string[] = []) => {
    deletedKeys.push(...keys)
  },
}))

interface Call<T> {
  from: JobSource
  key: string
  opts: JobOptions
  finish: (result: T) => void
  fail: (error: Error) => void
}
const probes: Call<ProbeResult>[] = []
const encodes: Call<EncodeResult>[] = []
const diffs: Call<{ width: number; height: number; blob: Blob }>[] = []
/** Jobs wait until a test finishes them; aborting rejects, as in the real pool. */
function submit<T>(calls: Call<T>[], from: JobSource, key: string, opts: JobOptions): Promise<T> {
  const { promise, resolve, reject } = Promise.withResolvers<T>()
  opts.signal?.addEventListener('abort', () => reject(new DOMException('', 'AbortError')))
  calls.push({ from, key, opts, finish: resolve, fail: reject })
  return promise
}
mock.module('../engine/pool', () => ({
  CodecPool: class {
    probe = (from: JobSource, opts: JobOptions) => submit(probes, from, 'probe', opts)
    encode = (from: JobSource, spec: VariantSpec, opts: JobOptions) => submit(encodes, from, variantKey(spec), opts)
    diff = (from: JobSource, _encoded: Blob, opts: JobOptions) => submit(diffs, from, 'diff', opts)
  },
}))
// Loaded after the mocks: session creates its codec pool when the module first evaluates.
const session = await import('./session')
const { addFiles, applyPreset, applyToAll, openLadder, pickSmallest, requestDiff, resetTune, restOn, restoreSession, setLimits, setLook, tick, tune, useSession } = session
const { useSettings } = await import('./settings')

const STARE: Goal = { kind: 'look', look: 'stare' }
const settled = () => new Promise((resolve) => setTimeout(resolve))

function variant(format: FormatId, goal: Goal, opts: Partial<Variant> = {}): Variant {
  const spec = { format, goal }
  return {
    key: variantKey(spec),
    spec,
    status: 'done',
    quality: 60,
    score: 81,
    met: true,
    bytes: 1_000,
    ms: 1,
    blob: new Blob([format]),
    viewUrl: null,
    previewBlob: null,
    error: null,
    ...opts,
  }
}

function entry(id: string, opts: Partial<ImageEntry> = {}): ImageEntry {
  const results = [variant('jpeg', STARE), variant('webp', STARE)]
  return {
    id,
    name: `${id}.png`,
    relativePath: `${id}.png`,
    folder: '',
    file: new File([], `${id}.png`),
    bytes: 100_000,
    sourceType: 'png',
    status: 'ready',
    width: 4000,
    height: 3000,
    sourceWidth: 4000,
    sourceHeight: 3000,
    hasAlpha: false,
    originalUrl: null,
    thumbUrl: null,
    patch: null,
    error: null,
    variants: Object.fromEntries(results.map((v) => [v.key, v])),
    pinned: null,
    ...opts,
  }
}

const show = (...images: ImageEntry[]) =>
  useSession.setState({ images: Object.fromEntries(images.map((i) => [i.id, i])), order: images.map((i) => i.id), selectedId: null })
const imageOf = (id: string) => useSession.getState().images[id]
const encodeOf = (id: string, key: string) => encodes.findLast((c) => c.from.imageId === id && c.key === key)!

const probed = (width: number, height: number, sourceWidth = width, sourceHeight = height): ProbeResult => ({
  width,
  height,
  sourceWidth,
  sourceHeight,
  hasAlpha: false,
  displayBlob: null,
  thumbBlob: new Blob(['thumb']),
  patch: { x: 0, y: 0, size: 192 },
})
const encoded = (quality: number): EncodeResult => ({
  blob: new Blob([`q${quality}`]),
  bytes: 500,
  width: 1,
  height: 1,
  quality,
  score: 80.5,
  met: true,
  ms: 1,
  previewBlob: null,
})

describe('restoring the saved session', () => {
  test('a version 1 session comes back with its images and picks, and its results are solved again', async () => {
    const restoring = restoreSession()
    const adding = addFiles({
      files: [{ file: new File(['new'], 'new.png', { type: 'image/png' }), relativePath: 'new.png', sourceType: 'png' }],
      skipped: [],
    })
    // As version 1 stored it: no source size. Its results are gone: the database upgrade clears them.
    const probe: SavedProbe = { width: 800, height: 600, hasAlpha: false, displayBlob: null, thumbBlob: new Blob(), patch: { x: 0, y: 0, size: 192 } }
    const image = (id: string, name: string, opts: Partial<SavedImage> = {}): SavedImage => ({
      id, name, relativePath: name, folder: '', file: new File(['old'], name), sourceType: 'png', status: 'ready', error: null, probe, ...opts,
    })
    saved.resolve({
      meta: { order: ['img1', 'img2', 'img3', 'img4'], selectedId: 'img1', view: 'stage', pinned: { img2: 'avif@55', img3: 'original', img4: 'png' } },
      images: [image('img1', 'bad.png', { status: 'error', error: 'unreadable', probe: null }), image('img2', 'tuned.png'), image('img3', 'kept.png'), image('img4', 'lossless.png')],
      variants: [],
    })
    await Promise.all([restoring, adding])

    const { images, order } = useSession.getState()
    expect(order.map((id) => images[id].name)).toEqual(['bad.png', 'tuned.png', 'kept.png', 'lossless.png', 'new.png'])
    // Another tab may be adding to the same saved session: ids must not be guessable by counting.
    expect(savedImages.map((i) => i.name)).toEqual(['new.png'])
    expect(savedImages[0].id).toMatch(/^\d+(-\d+){3}$/)
    expect(order.map((id) => images[id].pinned)).toEqual([null, 'avif@55', 'original', 'png', null])
    expect(images.img2).toMatchObject({ status: 'ready', width: 800, sourceWidth: 800, sourceHeight: 600 })
    expect(images.img2.variants['avif@55']).toMatchObject({ status: 'queued', quality: 55 })
    expect(images.img2.variants['avif~stare'].status).toBe('queued')
    expect(images.img1.variants).toEqual({})
  })
})

describe('with images', () => {
  beforeEach(() => {
    session.clearAll()
    useSettings.setState({ ...useSettings.getInitialState(), enabled: ['webp', 'jpeg'] })
    for (const list of [probes, encodes, diffs, savedVariants, deletedKeys]) list.length = 0
  })

  test('jobs are ordered by the look and selection of the moment, not of when they were queued', async () => {
    await addFiles({ files: [{ file: new File(['a'], 'a.png'), relativePath: 'a.png', sourceType: 'png' }], skipped: [] })
    const [id] = useSession.getState().order
    const priority = (look: string) => encodeOf(id, `webp~${look}`).opts.priority!()
    expect(priority('stare')).toBeGreaterThan(priority('glance'))
    setLook('glance')
    expect(priority('glance')).toBeGreaterThan(priority('stare'))
    const selected = priority('stare')
    useSession.setState({ selectedId: null })
    expect(selected).toBeGreaterThan(priority('stare'))
  })

  test('setLook moves a pick to the same format at the new look; tuned results and originals stay', () => {
    const tuned = variant('webp', { kind: 'quality', quality: 40 })
    show(
      entry('a', { pinned: 'jpeg~stare' }),
      entry('b', { pinned: tuned.key, variants: { [tuned.key]: tuned } }),
      entry('c', { pinned: 'original' }),
      entry('d'),
    )
    setLook('flicker')
    expect(['a', 'b', 'c', 'd'].map((id) => imageOf(id).pinned)).toEqual(['jpeg~flicker', 'webp@40', 'original', null])
  })

  test('a byte limit replaces the looks and back, carrying picks over and keeping tuned results', () => {
    const tuned = variant('webp', { kind: 'quality', quality: 40 })
    const a = entry('a', { pinned: 'jpeg~stare' })
    show({ ...a, variants: { ...a.variants, [tuned.key]: tuned } })
    setLimits({ maxBytes: 50_000 })
    expect(Object.keys(imageOf('a').variants)).toEqual(['jpeg<50000', 'webp<50000', 'webp@40'])
    expect(imageOf('a').variants['webp@40']).toBe(tuned)
    expect(imageOf('a').pinned).toBe('jpeg<50000')
    expect(deletedKeys).toEqual(['jpeg~stare', 'webp~stare'])
    expect(imageOf('a').status).toBe('ready')
    expect(probes).toEqual([])
    setLimits({ maxBytes: null })
    expect(imageOf('a').pinned).toBe('jpeg~stare')
    // The encodes for the limit were called off.
    expect(encodeOf('a', 'jpeg<50000').opts.signal!.aborted).toBe(true)
  })

  test('a new size re-reads and re-solves the images it changes, and leaves smaller ones alone', async () => {
    const small = entry('small', { width: 800, height: 600, sourceWidth: 800, sourceHeight: 600 })
    const tuned = variant('webp', { kind: 'quality', quality: 40 })
    show(entry('big', { pinned: tuned.key, variants: { [tuned.key]: tuned } }), small)
    setLimits({ maxEdge: 2000 })
    expect(imageOf('small').variants['jpeg~stare']).toBe(small.variants['jpeg~stare'])
    expect(imageOf('big')).toMatchObject({ status: 'probing', width: 2000, height: 1500, pinned: 'webp@40' })
    expect(imageOf('big').variants['webp@40'].status).toBe('queued')
    expect(probes.map((c) => c.from)).toMatchObject([{ imageId: 'big', resize: { maxEdge: 2000 } }])
    // Still reading at 2000 when the size changes again: only the last probe counts.
    setLimits({ maxEdge: 1000 })
    probes[0].finish(probed(2000, 1500, 4000, 3000))
    probes[1].finish(probed(1000, 750, 4000, 3000))
    await settled()
    expect(imageOf('big')).toMatchObject({ status: 'ready', width: 1000, height: 750, sourceWidth: 4000 })
  })

  test('a file that can’t be read stays so, but one whose worker broke is tried again on the next visit', async () => {
    show(entry('bad'), entry('unlucky'))
    setLimits({ maxEdge: 2000 })
    probes.find((c) => c.from.imageId === 'bad')!.fail(new Error('damaged'))
    probes.find((c) => c.from.imageId === 'unlucky')!.fail(Object.assign(new Error('gone'), { name: 'WorkerError' }))
    await settled()
    expect([imageOf('bad'), imageOf('unlucky')]).toMatchObject([{ status: 'error' }, { status: 'error', error: 'gone' }])
    const stored = (id: string) => savedImages.findLast((i) => i.id === id)
    expect([stored('bad'), stored('unlucky')]).toMatchObject([{ status: 'error', error: 'damaged' }, { status: 'probing', error: null }])
  })

  test('once a photo is read it gets the formats that suit it', async () => {
    useSettings.setState({ enabled: ['webp', 'png'] })
    show(entry('tall', { sourceType: 'jpeg', status: 'probing', variants: {}, width: null, height: null, sourceWidth: null, sourceHeight: null }))
    setLook('glance')
    expect(Object.keys(imageOf('tall').variants)).toEqual(['webp~flicker', 'webp~stare', 'webp~glance'])
    setLimits({ maxEdge: 20_000 })
    probes.findLast((c) => c.from.imageId === 'tall')!.finish(probed(1200, 18_000))
    await settled()
    expect(Object.keys(imageOf('tall').variants)).toEqual(['png'])
  })

  test('a result that arrives after its settings changed is ignored', async () => {
    show(entry('a', { variants: {} }))
    setLook('stare')
    const old = encodeOf('a', 'jpeg~stare')
    setLimits({ maxEdge: 2000 })
    old.finish(encoded(70))
    await settled()
    expect(imageOf('a').variants['jpeg~stare'].status).toBe('queued')
    encodeOf('a', 'jpeg~stare').finish(encoded(71))
    await settled()
    expect(imageOf('a').variants['jpeg~stare']).toMatchObject({ status: 'done', quality: 71, score: 80.5, met: true })
    expect(savedVariants.filter((v) => v.key === 'jpeg~stare')).toHaveLength(1)
  })

  test('a preset sets everything at once, and an export of a format it drops goes back to the picks', () => {
    useSettings.setState({ enabled: ['avif', 'jpeg'], exportContent: 'avif' })
    show(entry('a'))
    applyPreset('email')
    expect(useSettings.getState()).toMatchObject({ enabled: ['jpeg', 'png-lossy'], maxEdge: 1600, maxBytes: 500_000, widths: [], exportContent: 'picks' })
    expect(Object.keys(imageOf('a').variants)).toEqual(['jpeg<500000', 'png-lossy<500000'])
  })

  test('tuning adds one result per format, reset returns to the current goal', () => {
    show(entry('a'))
    tune('a', 'jpeg', 30)
    tune('a', 'jpeg', 40)
    expect(Object.keys(imageOf('a').variants)).toEqual(['jpeg~stare', 'webp~stare', 'jpeg@40'])
    expect(imageOf('a').pinned).toBe('jpeg@40')
    expect(encodeOf('a', 'jpeg@30').opts.signal!.aborted).toBe(true)
    // Survives a reload mid-encode.
    expect(savedVariants.at(-1)).toMatchObject({ key: 'jpeg@40', status: 'queued' })
    resetTune('a', 'jpeg')
    expect(imageOf('a').pinned).toBe('jpeg~stare')
    // The quality the look landed on is that same file.
    tune('a', 'jpeg', 60)
    expect(imageOf('a').pinned).toBe('jpeg~stare')
  })

  test('the heat map is made once, and revoked with its result', async () => {
    show(entry('a'))
    const revoked: string[] = []
    const revoke = URL.revokeObjectURL
    URL.revokeObjectURL = (url) => void revoked.push(url)
    try {
      const both = Promise.all([requestDiff('a', 'jpeg~stare'), requestDiff('a', 'jpeg~stare')])
      expect(diffs).toHaveLength(1)
      diffs[0].finish({ width: 1, height: 1, blob: new Blob(['heat']) })
      const [url, again] = await both
      expect(url).toStartWith('blob:')
      expect(again).toBe(url)
      expect(await requestDiff('a', 'original')).toBeNull()
      session.removeImage('a')
      await settled()
      expect(revoked).not.toContain(url!)
      useSession.setState({ notice: null })
      await settled()
      expect(revoked).toContain(url!)
    } finally {
      URL.revokeObjectURL = revoke
    }
  })

  test('a file of another look picked by hand stays put when the look changes, but not under a byte limit', () => {
    show(entry('a', { pinned: 'webp~glance', variants: { 'webp~stare': variant('webp', STARE), 'webp~glance': variant('webp', { kind: 'look', look: 'glance' }) } }))
    useSettings.setState({ enabled: ['webp'] })
    setLook('flicker')
    expect(imageOf('a').pinned).toBe('webp~glance')
    setLimits({ maxBytes: 5_000 })
    expect(imageOf('a').pinned).toBe('webp<5000')
  })

  test('the thread rests on an extra file without encoding it again, and gives it back', async () => {
    show(entry('a'))
    const before = encodes.length
    const close = openLadder('a', 'webp')
    const asked = encodes.slice(before).map((c) => c.key)
    expect(asked).toEqual(['webp@42', 'webp@27', 'webp@15', 'webp@80'])
    encodeOf('a', 'webp@42').finish(encoded(42))
    await settled()
    expect(useSession.getState().ladder!.rungs.map((v) => v.key)).toEqual(['webp@42'])

    savedVariants.length = 0
    restOn('a', 'webp@42')
    expect(encodes.length).toBe(before + asked.length)
    expect(imageOf('a').pinned).toBe('webp@42')
    expect(imageOf('a').variants['webp@42'].bytes).toBe(500)
    expect(savedVariants.map((v) => [v.key, v.status])).toEqual([['webp@42', 'done']])
    expect(useSession.getState().ladder!.rungs).toEqual([])

    resetTune('a', 'webp')
    expect(imageOf('a').pinned).toBe('webp~stare')
    expect(useSession.getState().ladder!.rungs.map((v) => v.key)).toEqual(['webp@42'])

    close()
    expect(useSession.getState().ladder).toBeNull()
    encodeOf('a', 'webp@27').finish(encoded(27))
    await settled()
    expect(useSession.getState().ladder).toBeNull()
  })

  test('the smallest for all lets go of every pick, and undo brings them and the look back', () => {
    const tuned = variant('webp', { kind: 'quality', quality: 30 })
    show(entry('a', { pinned: 'webp~stare' }), entry('b', { pinned: tuned.key, variants: { ...entry('b').variants, [tuned.key]: tuned } }), entry('c', { pinned: 'original' }))
    const pins = () => ['a', 'b', 'c'].map((id) => imageOf(id).pinned)
    pickSmallest(undefined, 'glance')
    expect(pins()).toEqual([null, null, null])
    expect(useSettings.getState().look).toBe('glance')
    useSession.getState().notice!.undo!()
    expect(pins()).toEqual(['webp~stare', 'webp@30', 'original'])
    expect(useSettings.getState().look).toBe('stare')
  })

  test('the smallest of another look for some images picks their files and leaves the look alone', () => {
    const glance = { kind: 'look', look: 'glance' } as const
    const files = Object.fromEntries([variant('jpeg', glance, { bytes: 700 }), variant('webp', glance, { bytes: 600 })].map((v) => [v.key, v]))
    show(entry('a', { variants: files }), entry('b'))
    pickSmallest(['a'], 'glance')
    expect(['a', 'b'].map((id) => imageOf(id).pinned)).toEqual(['webp~glance', null])
    expect(useSettings.getState().look).toBe('stare')
  })

  test('undo makes a quality again that another one took the place of', () => {
    const tuned = variant('webp', { kind: 'quality', quality: 30 })
    show(entry('a', { pinned: tuned.key, variants: { [tuned.key]: tuned } }))
    applyToAll({ format: 'webp', goal: { kind: 'quality', quality: 55 } })
    expect(Object.keys(imageOf('a').variants)).toEqual(['webp@55'])
    useSession.getState().notice!.undo!()
    expect(imageOf('a').pinned).toBe('webp@30')
    expect(encodeOf('a', 'webp@30')).toBeDefined()
  })

  test('a removal can be undone as long as the notice offers it, and is final after that', async () => {
    const queued = variant('webp', STARE, { status: 'encoding', blob: null, bytes: null })
    show(entry('a'), entry('b', { variants: { 'jpeg~stare': variant('jpeg', STARE), 'webp~stare': queued } }), entry('c'))
    useSession.setState({ selectedId: 'b', view: 'grid', notice: null })
    deletedImages.length = 0
    session.removeImages(['b', 'c'])
    expect(useSession.getState()).toMatchObject({ order: ['a'], selectedId: 'a' })
    expect(deletedImages).toEqual([])
    const before = encodes.length
    useSession.getState().notice!.undo!()
    expect(useSession.getState()).toMatchObject({ order: ['a', 'b', 'c'], selectedId: 'b', view: 'grid' })
    // Its other result is still there; the one that was cancelled is made again.
    const again = encodes.slice(before).map((c) => `${c.from.imageId} ${c.key}`)
    expect(again).toContain('b webp~stare')
    expect(again).not.toContain('b jpeg~stare')

    session.clearAll()
    expect(useSession.getState()).toMatchObject({ order: [], view: 'stage' })
    const { undo } = useSession.getState().notice!
    useSession.setState({ notice: null })
    expect(deletedImages).toEqual(['a', 'b', 'c'])
    undo!()
    expect(useSession.getState().order).toEqual([])
  })

  describe('downloads', () => {
    const page = Reflect.get(globalThis, 'document')
    const saved: string[] = []
    beforeEach(() => {
      saved.length = 0
      const link = () => ({ download: '', click() { saved.push(this.download) }, remove() {} })
      Object.assign(globalThis, { document: { createElement: link, body: { append() {} } } })
      useSettings.setState({ enabled: ['jpeg', 'webp'], widths: [], exportContent: 'picks', exportDestination: 'zip' })
      useSession.setState({ finished: null, notice: null })
      usePro.setState({ licence: null })
    })
    afterAll(() => {
      Object.assign(globalThis, { document: page })
      Object.assign(SHOP, { buyUrl: '' })
      usePro.setState({ step: null, wanted: null })
    })
    const working = (id: string) =>
      entry(id, { variants: { 'jpeg~stare': variant('jpeg', STARE, { blob: new Blob(['1234']) }), 'webp~stare': variant('webp', STARE, { status: 'encoding', blob: null, bytes: null }) } })
    const finish = (id: string, blob: Blob) =>
      useSession.setState((s) => ({ images: { ...s.images, [id]: { ...s.images[id], variants: { ...s.images[id].variants, 'webp~stare': variant('webp', STARE, { blob, bytes: 2 }) } } } }))

    test('wait for every image, also for one whose smallest format is still open', async () => {
      show(entry('a'), working('b'))
      const all = session.runExport()
      await settled()
      expect(useSession.getState().exporting).toEqual({ done: 1, total: 2 })
      expect(saved).toEqual([])
      finish('b', new Blob(['12']))
      await all
      expect(saved).toEqual(['stareproof-compressed.zip'])
      expect(useSession.getState()).toMatchObject({ exporting: null, finished: { images: 2, files: 2, before: 200_000, after: 6, folder: null } })
    })

    test('can be cancelled while they wait, and started again', async () => {
      show(working('a'))
      const first = session.runExport()
      await settled()
      session.cancelExport()
      const second = session.runExport()
      await first
      expect(useSession.getState().exporting).toEqual({ done: 0, total: 1 })
      finish('a', new Blob(['12']))
      await second
      expect(saved).toHaveLength(1)
    })

    test('name the images that are missing, and keep saying so', async () => {
      show(entry('a'), entry('b', { variants: { 'jpeg~stare': variant('jpeg', STARE, { status: 'error', blob: null }) }, sourceType: 'heic' }))
      useSettings.setState({ enabled: ['jpeg'] })
      await session.runExport()
      expect(useSession.getState().notice).toMatchObject({ text: 'Not included, no result: b.png', stay: true })
    })

    test('of more images than are free ask for Pro, and nothing is downloaded', async () => {
      SHOP.buyUrl = 'https://buy.example'
      show(...Array.from({ length: SHOP.free + 1 }, (_, i) => entry(`n${i}`)))
      await session.runExport()
      expect(saved).toEqual([])
      expect(usePro.getState()).toMatchObject({ step: 'offer' })
      expect(usePro.getState().wanted).toHaveLength(SHOP.free + 1)
      await session.runExport(usePro.getState().wanted!.slice(0, SHOP.free))
      expect(saved).toHaveLength(1)
    })
  })

  test('ticks follow the order of the images and go with them', () => {
    show(entry('a'), entry('b'), entry('c'))
    tick(['c', 'a', 'gone'])
    expect(useSession.getState().ticked).toEqual(['a', 'c'])
    session.removeImage('a')
    expect(useSession.getState().ticked).toEqual(['c'])
  })

  describe('applyToAll', () => {
    test('a format without transparency skips images whose transparency is not known yet', () => {
      show(entry('a'), entry('b', { status: 'probing' }))
      applyToAll({ format: 'jpeg', goal: STARE })
      expect(imageOf('a').pinned).toBe('jpeg~stare')
      expect(imageOf('b').pinned).toBeNull()
    })

    test('a format that keeps transparency still applies to them', () => {
      show(entry('a'), entry('b', { status: 'probing' }))
      applyToAll({ format: 'webp', goal: STARE })
      expect(imageOf('b').pinned).toBe('webp~stare')
    })

    test('for some images it leaves the others and the look alone; for all it sets the look', () => {
      show(entry('a'), entry('b'))
      const spec = { format: 'webp', goal: { kind: 'look', look: 'glance' } } as const
      applyToAll(spec, ['b'])
      expect(['a', 'b'].map((id) => imageOf(id).pinned)).toEqual([null, 'webp~glance'])
      expect(useSettings.getState().look).toBe('stare')
      applyToAll(spec)
      expect(['a', 'b'].map((id) => imageOf(id).pinned)).toEqual(['webp~glance', 'webp~glance'])
      expect(useSettings.getState().look).toBe('glance')
    })

    test('the user’s own quality is encoded for every image', () => {
      show(entry('a'), entry('b'))
      applyToAll({ format: 'webp', goal: { kind: 'quality', quality: 33 } })
      expect(['a', 'b'].map((id) => imageOf(id).pinned)).toEqual(['webp@33', 'webp@33'])
      expect(encodes.map((c) => c.key)).toEqual(['webp@33', 'webp@33'])
    })
  })
})
