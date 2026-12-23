import { describe, expect, test } from 'bun:test'
import { FORMATS, formatsFor, outputPath, renamed, outputSize, plannedSpecs, variantKey, type VariantSpec } from './formats'

const avif: VariantSpec = { format: 'avif', goal: { kind: 'look', look: 'stare' } }

describe('variantKey', () => {
  test('one key per kind of goal', () => {
    expect(variantKey(avif)).toBe('avif~stare')
    expect(variantKey({ format: 'avif', goal: { kind: 'quality', quality: 55 } })).toBe('avif@55')
    expect(variantKey({ format: 'avif', goal: { kind: 'fit', maxBytes: 200_000 } })).toBe('avif<200000')
    expect(variantKey({ format: 'png', goal: { kind: 'lossless' } })).toBe('png')
  })
})

describe('plannedSpecs', () => {
  test('default formats: three looks per lossy format, one lossless png, quick formats first', () => {
    const enabled = FORMATS.filter((f) => f.defaultEnabled).map((f) => f.id)
    expect(enabled).not.toContain('jxl')
    expect(plannedSpecs(enabled.toReversed(), null).map(variantKey)).toEqual([
      'jpeg~flicker', 'jpeg~stare', 'jpeg~glance',
      'webp~flicker', 'webp~stare', 'webp~glance',
      'avif~flicker', 'avif~stare', 'avif~glance',
      'png-lossy~flicker', 'png-lossy~stare', 'png-lossy~glance',
      'png',
    ])
  })

  test('with a byte limit: one result per lossy format, lossless png still once', () => {
    expect(plannedSpecs(['avif', 'png', 'jpeg'], 200_000).map(variantKey)).toEqual(['jpeg<200000', 'avif<200000', 'png'])
  })

  test('nothing enabled, nothing to encode', () => {
    expect(plannedSpecs([], null)).toEqual([])
  })
})

describe('outputSize', () => {
  test('maxEdge limits the longest edge, in either orientation', () => {
    expect(outputSize(4000, 3000, { maxEdge: 2000 })).toEqual({ width: 2000, height: 1500 })
    expect(outputSize(3000, 4000, { maxEdge: 2000 })).toEqual({ width: 1500, height: 2000 })
  })

  test('width sets the width', () => {
    expect(outputSize(3000, 4000, { width: 960 })).toEqual({ width: 960, height: 1280 })
  })

  test('never enlarges, never reaches zero', () => {
    expect(outputSize(800, 600, { maxEdge: 2000 })).toEqual({ width: 800, height: 600 })
    expect(outputSize(800, 600, { width: 960 })).toEqual({ width: 800, height: 600 })
    expect(outputSize(800, 600, null)).toEqual({ width: 800, height: 600 })
    expect(outputSize(10_000, 3, { maxEdge: 100 })).toEqual({ width: 100, height: 1 })
  })
})

test('renamed: folder and type stay, numbers line up, and nothing breaks out of its folder', () => {
  expect(renamed('shots/v1.2/photo.final.JPG', '{name}-web', 3, 24)).toBe('shots/v1.2/photo.final-web.JPG')
  expect(renamed('a/photo.jpg', 'cafe-{n}', 3, 240)).toBe('a/cafe-003.jpg')
  expect(renamed('{n}.jpg', '{name}', 3, 9)).toBe('{n}.jpg')
  expect(renamed('photo.jpg', '../{name}', 1, 1)).toBe('..-photo.jpg')
  expect(renamed('noext', '  ', 1, 1)).toBe('noext')
})

describe('outputPath', () => {
  test('replaces the extension and keeps the folder tree', () => {
    expect(outputPath('shots/a/photo.JPG', avif)).toBe('shots/a/photo.avif')
    expect(outputPath('shots/a/photo.JPG', avif, { suffix: '-1280' })).toBe('shots/a/photo-1280.avif')
  })

  test('both png formats write .png, jpeg writes .jpg', () => {
    expect(outputPath('photo.heic', { ...avif, format: 'png-lossy' })).toBe('photo.png')
    expect(outputPath('photo.heic', { format: 'png', goal: { kind: 'lossless' } })).toBe('photo.png')
    expect(outputPath('x.png', { ...avif, format: 'jpeg' })).toBe('x.jpg')
  })

  test('only the last extension is replaced; dots in folders are untouched', () => {
    expect(outputPath('v1.2/my.photo.final.png', avif)).toBe('v1.2/my.photo.final.avif')
    expect(outputPath('v1.2/noext', avif)).toBe('v1.2/noext.avif')
  })
})

test('formatsFor: no PNG of a photo that was compressed already, no WebP past its size, but always something', () => {
  const photo = { sourceType: 'jpeg', hasAlpha: false, width: 4000, height: 3000 } as const
  expect(formatsFor(['avif', 'webp', 'png-lossy', 'png'], photo)).toEqual(['avif', 'webp'])
  expect(formatsFor(['png-lossy', 'png'], photo)).toEqual(['png-lossy', 'png'])
  expect(formatsFor(['avif', 'png'], { ...photo, sourceType: 'heic', hasAlpha: true })).toEqual(['avif', 'png'])
  expect(formatsFor(['avif', 'webp', 'png'], { ...photo, sourceType: 'png', height: 18_000 })).toEqual(['avif', 'png'])
})
