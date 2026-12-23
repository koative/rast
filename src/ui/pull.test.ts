import { describe, expect, test } from 'bun:test'
import { fileAt, heightOf, reachOf, stepFrom, stopsTo, type ThreadPhoto } from './pull'

const photo: ThreadPhoto = {
  id: 'a',
  url: null,
  thumbUrl: null,
  width: 100,
  height: 100,
  bytes: 800,
  alpha: false,
  // 'big' came out larger than the original; 'twin' is the same size as 'stare'.
  files: [900, 400, 200, 200, 100].map((bytes, i) => ({ key: ['big', 'flicker', 'stare', 'twin', 'low'][i], url: '', bytes })),
  stop: 'stare',
  measuring: false,
  rest: 'stare',
  marks: ['flicker', 'stare', null],
  heat: null,
}
const span = { top: 100, bottom: 500, reach: 4 }

describe('the thread’s scale', () => {
  test('every halving is the same distance down, and nothing hangs above the original or below the end', () => {
    expect(stopsTo(800, 200)).toBe(2)
    expect(photo.files.map((f) => heightOf(photo, f, span))).toEqual([100, 200, 300, 300, 400])
    expect(heightOf(photo, null, span)).toBe(100)
    expect(heightOf(photo, { key: 'x', url: '', bytes: 1 }, span)).toBe(500)
  })

  test('reaches past the smallest solved file, extra files or not', () => {
    expect(reachOf(photo, 2)).toBe(4)
    expect(reachOf({ ...photo, stop: null, marks: [null] }, 2)).toBe(4)
  })

  test('hangs on the closest real file, never on one larger than the original', () => {
    expect(fileAt(photo, 90, span)).toBeNull()
    expect(fileAt(photo, 260, span)?.key).toBe('stare')
    expect(fileAt(photo, 999, span)?.key).toBe('low')
  })

  test('arrow keys walk the sizes, past equal ones, and stop at both ends', () => {
    expect(stepFrom(photo, null, 1)).toBe('flicker')
    expect(stepFrom(photo, 'stare', 1)).toBe('low')
    expect(stepFrom(photo, 'low', 1)).toBe('low')
    expect(stepFrom(photo, 'low', -1)).toBe('twin')
    expect(stepFrom(photo, 'flicker', -1)).toBeNull()
    expect(stepFrom(photo, null, -1)).toBeNull()
  })
})
