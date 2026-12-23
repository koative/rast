import { describe, expect, test } from 'bun:test'
import { variantKey, type FormatId, type Goal } from '../engine/formats'
import { planExport, snippetFor, type ExportSettings } from './export-plan'
import { ORIGINAL, type ImageEntry, type Variant } from './types'

const SETTINGS: ExportSettings = {
  enabled: ['avif', 'webp', 'jpeg'],
  look: 'stare',
  maxBytes: null,
  maxEdge: 2560,
  widths: [960, 1920, 2560, 2880],
  names: '{name}',
  exportContent: 'picks',
}
const STARE: Goal = { kind: 'look', look: 'stare' }

function variant(format: FormatId, bytes: number, status: Variant['status'] = 'done', goal: Goal = STARE): Variant {
  const spec = { format, goal }
  const blob = status === 'done' ? new Blob([format]) : null
  return { key: variantKey(spec), spec, status, quality: 60, score: 81, met: true, bytes, ms: 1, blob, viewUrl: null, previewBlob: null, error: null }
}

function image(id: string, relativePath: string, variants: Variant[], opts: Partial<ImageEntry> = {}): ImageEntry {
  return {
    id,
    name: relativePath,
    relativePath,
    folder: '',
    file: new File([], relativePath),
    bytes: 9_000_000,
    sourceType: 'jpeg',
    status: 'ready',
    width: 2560,
    height: 1440,
    sourceWidth: 5120,
    sourceHeight: 2880,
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

const srcs = (html: string) =>
  [...html.matchAll(/src(?:set)?="([^"]*)"/g)].flatMap(([, list]) => list.split(', ').map((c) => decodeURIComponent(c.split(' ')[0])))

describe('planExport', () => {
  test('without widths: one file per image and nothing left to encode', () => {
    const images = [image('a', 'x/a.jpg', [variant('avif', 10), variant('jpeg', 20)])]
    const { files } = planExport(images, { ...SETTINGS, widths: [] })
    expect(files.map((f) => f.path)).toEqual(['x/a.avif'])
    expect(files[0].encode).toBeNull()
  })

  test('with widths: the picked format below the image’s own width, and a JPEG that already exists as fallback', () => {
    const { files } = planExport([image('a', 'x/a.jpg', [variant('avif', 10), variant('jpeg', 20)])], SETTINGS)
    expect(files.map((f) => [f.path, f.encode])).toEqual([
      ['x/a.avif', null],
      ['x/a-960.avif', { spec: { format: 'avif', goal: STARE }, resize: { width: 960 } }],
      ['x/a-1920.avif', { spec: { format: 'avif', goal: STARE }, resize: { width: 1920 } }],
      ['x/a.jpg', null],
    ])
  })

  test('a fallback that does not exist is encoded: PNG for transparency, else JPEG', () => {
    const settings = { ...SETTINGS, enabled: ['avif' as const], widths: [960] }
    const last = (img: ImageEntry) => planExport([img], settings).files.at(-1)
    expect(last(image('a', 'a.png', [variant('avif', 10)], { hasAlpha: true }))).toMatchObject({
      path: 'a.png',
      encode: { spec: { format: 'png-lossy' }, resize: { maxEdge: 2560 } },
    })
    expect(last(image('a', 'a.png', [variant('avif', 10)]))).toMatchObject({ path: 'a.jpg', encode: { spec: { format: 'jpeg' } } })
  })

  test('a kept original gets its widths in its own format', () => {
    const { files } = planExport([image('a', 'a.webp', [variant('avif', 10)], { pinned: ORIGINAL, sourceType: 'webp' })], SETTINGS)
    expect(files.map((f) => f.path)).toEqual(['a.webp', 'a-960.webp', 'a-1920.webp', 'a.jpg'])
  })

  test('names: numbers count all images, also when only some are exported, and originals are named too', () => {
    const images = [image('a', 'x/a.jpg', [variant('avif', 10)]), image('b', 'x/b.jpg', [variant('avif', 10)]), image('c', 'c.webp', [], { pinned: ORIGINAL, sourceType: 'webp' })]
    const settings = { ...SETTINGS, widths: [], names: 'cafe-{n}' }
    const paths = (only?: string[]) => planExport(images, settings, only).files.map((f) => f.path)
    expect(paths()).toEqual(['x/cafe-1.avif', 'x/cafe-2.avif', 'cafe-3.webp'])
    expect(paths(['b'])).toEqual(['x/cafe-2.avif'])
  })

  test('images that differ only in type keep it in the name', () => {
    const images = [image('a', 'x/a.jpg', [variant('avif', 10)]), image('b', 'x/A.png', [variant('avif', 10)]), image('c', 'a.jpg', [variant('avif', 10)])]
    const paths = (names: string) => planExport(images, { ...SETTINGS, widths: [], names }).files.map((f) => f.path)
    expect(paths('{name}')).toEqual(['x/a.jpg.avif', 'x/A.png.avif', 'a.avif'])
    expect(paths('{name}-{n}')).toEqual(['x/a-1.avif', 'x/A-2.avif', 'a-3.avif'])
  })

  test('a format that is not made by itself is made when it is asked for', () => {
    const { files, pending, failed } = planExport([image('a', 'a.jpg', [variant('avif', 10)])], { ...SETTINGS, enabled: ['avif', 'png'], widths: [], exportContent: 'png' })
    expect(files).toMatchObject([{ path: 'a.png', blob: null, encode: { spec: { format: 'png' } } }])
    expect({ pending, failed }).toEqual({ pending: 0, failed: [] })
  })

  test('counts images that are waiting and images that failed', () => {
    const images = [
      image('a', 'a.jpg', [variant('avif', 1, 'encoding')]),
      image('b', 'b.jpg', [], { status: 'error' }),
      image('c', 'c.jpg', [variant('jpeg', 1, 'error'), variant('avif', 1)]),
    ]
    expect(planExport(images, { ...SETTINGS, exportContent: 'jpeg' })).toMatchObject({ files: [], pending: 1, failed: ['b.jpg', 'c.jpg'] })
  })
})

test('snippets name exactly the files the plan writes, also when two images share a name', () => {
  const images = [
    image('a', 'my photo.jpg', [variant('avif', 10), variant('jpeg', 20)]),
    image('b', 'my photo.png', [variant('avif', 10), variant('jpeg', 20)]),
  ]
  const { files } = planExport(images, SETTINGS)
  expect(new Set(files.map((f) => f.path)).size).toBe(8)
  for (const img of images) {
    const own = files.filter((f) => f.imageId === img.id).map((f) => f.path)
    expect(srcs(snippetFor(img, files)).toSorted()).toEqual(own.toSorted())
  }
})
