import { describe, expect, test } from 'bun:test'
import { variantKey, type FormatId, type Goal, type LookId } from '../engine/formats'
import { autoPick, currentPick, failure, formatVariant, readyFiles, type PickSettings } from './pick'
import { ORIGINAL, type ImageEntry, type Variant } from './types'

const SETTINGS: PickSettings = { enabled: ['avif', 'webp', 'jpeg', 'png-lossy', 'png'], look: 'stare', maxBytes: null }
const LIMITED: PickSettings = { ...SETTINGS, maxBytes: 50_000 }

const look = (id: LookId): Goal => ({ kind: 'look', look: id })
const FIT: Goal = { kind: 'fit', maxBytes: 50_000 }
const LOSSLESS: Goal = { kind: 'lossless' }

function variant(format: FormatId, goal: Goal, bytes: number | null, opts: Partial<Variant> = {}): Variant {
  const spec = { format, goal }
  return {
    key: variantKey(spec),
    spec,
    status: 'done',
    quality: 60,
    score: 81,
    met: true,
    bytes,
    ms: 1,
    blob: null,
    viewUrl: null,
    previewBlob: null,
    error: null,
    ...opts,
  }
}

function image(variants: Variant[], opts: Partial<ImageEntry> = {}): ImageEntry {
  return {
    id: 'img1',
    name: 'photo.jpg',
    relativePath: 'photo.jpg',
    folder: '',
    file: new File([], 'photo.jpg'),
    bytes: 100_000,
    sourceType: 'jpeg',
    status: 'ready',
    width: 10,
    height: 10,
    sourceWidth: 10,
    sourceHeight: 10,
    hasAlpha: false,
    originalUrl: null,
    thumbUrl: null,
    patch: null,
    error: null,
    variants: Object.fromEntries(variants.map((v) => [v.key, v])),
    pinned: null,
    ...opts,
  }
}

const RESIZED = { sourceWidth: 40, sourceHeight: 40 }

describe('autoPick for a look', () => {
  test('the smallest finished result at the current look, ignoring smaller ones at other looks', () => {
    const img = image([
      variant('avif', look('stare'), 20_000),
      variant('avif', look('glance'), 9_000),
      variant('webp', look('stare'), 30_000),
      variant('webp', look('glance'), 8_000),
    ])
    expect(autoPick(img, SETTINGS)).toBe('avif~stare')
    expect(autoPick(img, { ...SETTINGS, look: 'glance' })).toBe('webp~glance')
  })

  test('a smaller file that misses the look is not picked, nor is the user’s own quality', () => {
    const img = image([
      variant('png-lossy', look('stare'), 5_000, { met: false }),
      variant('avif', { kind: 'quality', quality: 20 }, 4_000),
      variant('webp', look('stare'), 30_000),
    ])
    expect(autoPick(img, SETTINGS)).toBe('webp~stare')
  })

  test('lossless PNG reaches every look', () => {
    expect(autoPick(image([variant('png', LOSSLESS, 9_000), variant('webp', look('stare'), 30_000)]), SETTINGS)).toBe('png')
  })

  test('waits (null) while results are coming and none has reached the look yet', () => {
    const img = image([variant('avif', look('stare'), null, { status: 'encoding' }), variant('png-lossy', look('stare'), 9_000, { met: false })])
    expect(autoPick(img, SETTINGS)).toBeNull()
  })

  test('never picks JPEG for an image with transparency', () => {
    const img = image([variant('jpeg', look('stare'), 5_000), variant('webp', look('stare'), 30_000)], { hasAlpha: true })
    expect(autoPick(img, SETTINGS)).toBe('webp~stare')
  })

  test('the original when no result is smaller, unless the image was resized', () => {
    const results = [variant('png', LOSSLESS, 150_000), variant('webp', look('stare'), 100_000)]
    expect(autoPick(image(results), SETTINGS)).toBe(ORIGINAL)
    expect(autoPick(image(results, RESIZED), SETTINGS)).toBe('webp~stare')
  })

  test('an original of a type few programs open is only kept when that format is on', () => {
    const results = [variant('avif', look('stare'), 120_000)]
    expect(autoPick(image(results, { sourceType: 'heic' }), SETTINGS)).toBe('avif~stare')
    expect(autoPick(image(results, { sourceType: 'webp' }), SETTINGS)).toBe(ORIGINAL)
    expect(autoPick(image(results, { sourceType: 'webp' }), { ...SETTINGS, enabled: ['avif'] })).toBe('avif~stare')
  })

  test('a resized image with transparency still gets a result when only JPEG is on', () => {
    const results = [variant('jpeg', look('stare'), 50_000)]
    const only: PickSettings = { ...SETTINGS, enabled: ['jpeg'] }
    expect(autoPick(image(results, { hasAlpha: true }), only)).toBe(ORIGINAL)
    expect(autoPick(image(results, { hasAlpha: true, sourceWidth: 20 }), only)).toBe('jpeg~stare')
  })

  test('nothing reaches the look: the original, or the closest result of a resized image', () => {
    const results = [
      variant('jpeg', look('stare'), 9_000, { met: false, score: 61 }),
      variant('png-lossy', look('stare'), 5_000, { met: false, score: 55 }),
    ]
    expect(autoPick(image(results), SETTINGS)).toBe(ORIGINAL)
    expect(autoPick(image(results, RESIZED), SETTINGS)).toBe('jpeg~stare')
  })

  test('ignores results of formats that are switched off', () => {
    const img = image([variant('avif', look('stare'), 20_000), variant('webp', look('stare'), 30_000)])
    expect(autoPick(img, { ...SETTINGS, enabled: ['webp'] })).toBe('webp~stare')
  })
})

describe('autoPick within a byte limit', () => {
  test('the smallest that fits and looks the same: the limit is not there to be used up', () => {
    const img = image([
      variant('avif', FIT, 49_000, { score: 88 }),
      variant('webp', FIT, 30_000, { score: 84 }),
      variant('jpeg', FIT, 60_000, { score: 92, met: false }),
      variant('png', LOSSLESS, 90_000, { score: 100 }),
    ])
    expect(autoPick(img, LIMITED)).toBe('webp<50000')
  })

  test('loss shows in all that fit: the best of them, or the original when it fits itself', () => {
    const results = [variant('avif', FIT, 49_000, { score: 74 }), variant('webp', FIT, 48_000, { score: 61 })]
    expect(autoPick(image(results), LIMITED)).toBe('avif<50000')
    expect(autoPick(image(results, { bytes: 49_500 }), LIMITED)).toBe(ORIGINAL)
  })

  test('lossless PNG wins when it fits', () => {
    const img = image([variant('avif', FIT, 49_000, { score: 97 }), variant('png', LOSSLESS, 40_000, { score: 100 })])
    expect(autoPick(img, LIMITED)).toBe('png')
  })

  test('nothing fits: the smallest result, never an original over the limit', () => {
    const img = image([variant('avif', FIT, 60_000, { met: false }), variant('webp', FIT, 70_000, { met: false })])
    expect(autoPick(img, LIMITED)).toBe('avif<50000')
  })

  test('only a format without transparency is on: used once the original is over the limit', () => {
    const jpeg = [variant('jpeg', FIT, 30_000)]
    const see = { sourceType: 'png', hasAlpha: true } as const
    expect(autoPick(image(jpeg, see), { ...LIMITED, enabled: ['jpeg'] })).toBe('jpeg<50000')
    expect(autoPick(image(jpeg, { ...see, bytes: 40_000 }), { ...LIMITED, enabled: ['jpeg'] })).toBe(ORIGINAL)
  })
})

describe('failure', () => {
  const broken = (format: FormatId) => variant(format, look('stare'), 0, { status: 'error', error: 'no memory' })
  test('only when every format has tried and none has a result', () => {
    const all = { ...SETTINGS, enabled: ['avif', 'webp'] as FormatId[] }
    expect(failure(image([broken('avif'), broken('webp')]), all)).toBe('no memory')
    expect(failure(image([broken('avif'), variant('webp', look('stare'), 1_000)]), all)).toBeNull()
    expect(failure(image([broken('avif'), variant('webp', look('stare'), 0, { status: 'encoding' })]), all)).toBeNull()
    expect(failure(image([]), all)).toBeNull()
  })
})

describe('currentPick', () => {
  const results = [variant('avif', look('stare'), 20_000), variant('jpeg', look('flicker'), 60_000)]

  test("the user's sign-off wins over the automatic pick", () => {
    expect(currentPick(image(results, { pinned: 'jpeg~flicker' }), SETTINGS)).toBe('jpeg~flicker')
  })

  test('a sign-off on a format that was switched off falls back to the automatic pick', () => {
    expect(currentPick(image(results, { pinned: 'jpeg~flicker' }), { ...SETTINGS, enabled: ['avif'] })).toBe('avif~stare')
  })
})

describe('formatVariant', () => {
  test('the user’s own quality, else the current goal, else lossless', () => {
    const solved = [variant('avif', look('flicker'), 30_000), variant('avif', look('stare'), 20_000), variant('png', LOSSLESS, 90_000)]
    const tuned = variant('avif', { kind: 'quality', quality: 62 }, 24_000)
    expect(formatVariant(image(solved), 'avif', SETTINGS)?.key).toBe('avif~stare')
    expect(formatVariant(image([...solved, tuned]), 'avif', SETTINGS)?.key).toBe('avif@62')
    expect(formatVariant(image(solved), 'png', SETTINGS)?.key).toBe('png')
    expect(formatVariant(image([variant('avif', FIT, 1)]), 'avif', LIMITED)?.key).toBe('avif<50000')
    expect(formatVariant(image(solved), 'webp', SETTINGS)).toBeNull()
  })
})

describe('readyFiles', () => {
  const quality = (q: number): Goal => ({ kind: 'quality', quality: q })
  const all = (list: Variant[]) => image(list)
  const keys = (img: ImageEntry, format: FormatId, settings = SETTINGS) => readyFiles(img, format, settings).map((v) => v.key)

  test('one per look, strictest first, then the user’s own; lossless has one', () => {
    const img = all([variant('webp', quality(30), 5), variant('webp', look('glance'), 10, { quality: 50 }), variant('webp', look('flicker'), 30, { quality: 90 }), variant('webp', look('stare'), 20, { quality: 70 }), variant('png', LOSSLESS, 99)])
    expect(keys(img, 'webp')).toEqual(['webp~flicker', 'webp~stare', 'webp~glance', 'webp@30'])
    expect(keys(img, 'png')).toEqual(['png'])
    expect(keys(img, 'avif')).toEqual([])
  })

  test('looks that landed on the same file are offered once, unfinished ones each', () => {
    const img = all([variant('webp', look('flicker'), 30, { quality: 90 }), variant('webp', look('stare'), 30, { quality: 90 }), variant('webp', look('glance'), null, { status: 'queued' })])
    expect(keys(img, 'webp')).toEqual(['webp~flicker', 'webp~glance'])
  })

  test('a byte limit leaves one file', () => {
    expect(keys(all([variant('webp', FIT, 10)]), 'webp', LIMITED)).toEqual(['webp<50000'])
  })
})
