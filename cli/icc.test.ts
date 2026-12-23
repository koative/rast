import { describe, expect, test } from 'bun:test'
import { deflateSync } from 'node:zlib'
import './compress'
import { convertToSrgb, orient, readMetadata } from './icc'

const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0))
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
const fixed = (n: number) => u32(Math.round(n * 65536))

/** A matrix profile with Display P3 primaries (D50) and sRGB's own curve, as phones embed. */
function p3Profile(space = 'RGB '): Uint8Array {
  const curve = [...ascii('para'), ...u32(0), 0, 3, 0, 0, ...[2.4, 1 / 1.055, 0.055 / 1.055, 1 / 12.92, 0.04045].flatMap(fixed)]
  const colorants = [
    [0.51512, 0.2412, -0.00105],
    [0.29198, 0.69225, 0.04189],
    [0.1571, 0.06657, 0.78407],
  ]
  const blocks = [curve, ...colorants.map((xyz) => [...ascii('XYZ '), ...u32(0), ...xyz.flatMap(fixed)])]
  const names = ['rTRC', 'gTRC', 'bTRC', 'rXYZ', 'gXYZ', 'bXYZ']
  const start = 132 + names.length * 12
  const offsets = blocks.map((_, i) => start + blocks.slice(0, i).reduce((sum, b) => sum + b.length, 0))
  const bytes = [...new Array(16).fill(0), ...ascii(space), ...new Array(108).fill(0), ...u32(names.length)]
  for (const [i, name] of names.entries()) bytes.push(...ascii(name), ...u32(offsets[Math.max(0, i - 2)]), ...u32(0))
  return new Uint8Array([...bytes, ...blocks.flat()])
}

const pixel = (...rgb: number[]) => ({ data: new Uint8ClampedArray([...rgb, 200]), width: 1, height: 1 }) as unknown as ImageData

describe('convertToSrgb', () => {
  test('moves Display P3 colours to where a browser shows them', () => {
    // Expected values read back from an sRGB canvas filled with color(display-p3 …) in Chrome.
    for (const [from, to] of [
      [[204, 102, 51], [219, 94, 31]],
      [[60, 180, 90], [0, 183, 78]],
      [[30, 60, 200], [17, 61, 208]],
      [[240, 220, 40], [244, 219, 0]],
    ]) {
      const image = pixel(...from)
      convertToSrgb(image, p3Profile())
      for (const [i, value] of to.entries()) expect(Math.abs(image.data[i] - value)).toBeLessThanOrEqual(1)
      expect(image.data[3]).toBe(200)
    }
  })

  test('leaves neutral greys alone and clips what sRGB cannot show', () => {
    for (const level of [0, 1, 40, 128, 254, 255]) {
      const image = pixel(level, level, level)
      convertToSrgb(image, p3Profile())
      for (const value of image.data.slice(0, 3)) expect(Math.abs(value - level)).toBeLessThanOrEqual(1)
    }
    const red = pixel(255, 0, 0)
    convertToSrgb(red, p3Profile())
    expect([...red.data.slice(0, 3)]).toEqual([255, 0, 0])
  })

  test('refuses profiles it would get wrong', () => {
    expect(() => convertToSrgb(pixel(1, 2, 3), p3Profile('CMYK'))).toThrow('CMYK')
  })
})

describe('orient', () => {
  // 3 x 2, told apart by the red channel.
  const image = new ImageData(new Uint8ClampedArray([1, 2, 3, 4, 5, 6].flatMap((n) => [n, 0, 0, 255])), 3, 2)
  const look = ({ data, width }: ImageData) => {
    const reds = [...data].filter((_, i) => i % 4 === 0)
    return Array.from({ length: reds.length / width }, (_, y) => reds.slice(y * width, (y + 1) * width))
  }
  test('turns to the left, then mirrors', () => {
    expect(look(orient(image, { turns: 0 }))).toEqual([[1, 2, 3], [4, 5, 6]])
    expect(look(orient(image, { turns: 1 }))).toEqual([[3, 6], [2, 5], [1, 4]])
    expect(look(orient(image, { turns: 2 }))).toEqual([[6, 5, 4], [3, 2, 1]])
    expect(look(orient(image, { turns: 3 }))).toEqual([[4, 1], [5, 2], [6, 3]])
    expect(look(orient(image, { mirror: 'rows' }))).toEqual([[4, 5, 6], [1, 2, 3]])
    expect(look(orient(image, { turns: 1, mirror: 'columns' }))).toEqual([[6, 3], [5, 2], [4, 1]])
  })
})

describe('readMetadata', () => {
  const profile = p3Profile()

  test('jpeg: joins a profile split over segments, whatever their order', () => {
    const segment = (order: number, data: Uint8Array) => [0xff, 0xe2, 0, 16 + data.length, ...ascii('ICC_PROFILE\0'), order, 2, ...data]
    const jpeg = new Uint8Array([0xff, 0xd8, ...segment(2, profile.slice(100)), ...segment(1, profile.slice(0, 100)), 0xff, 0xda, 0, 2])
    expect([...readMetadata(jpeg, 'jpeg').icc!]).toEqual([...profile])
  })

  test('png: inflates the profile and notices animation', () => {
    const chunk = (type: string, data: number[]) => [...u32(data.length), ...ascii(type), ...data, 0, 0, 0, 0]
    const icc = [...ascii('Display\0'), 0, ...deflateSync(profile)]
    const png = new Uint8Array([...new Array(8).fill(0), ...chunk('IHDR', new Array(13).fill(0)), ...chunk('acTL', new Array(8).fill(0)), ...chunk('iCCP', icc), ...chunk('IDAT', [])])
    const { icc: found, animated } = readMetadata(png, 'png')
    expect([...found!]).toEqual([...profile])
    expect(animated).toBe(true)
  })

  test('avif: finds the turn, the mirror and colours it cannot convert', () => {
    const box = (type: string, ...data: number[]) => [...u32(8 + data.length), ...ascii(type), ...data]
    const nclx = (primaries: number, transfer: number) => box('colr', ...ascii('nclx'), 0, primaries, 0, transfer, 0, 6, 128)
    const read = (...boxes: number[][]) => readMetadata(new Uint8Array(boxes.flat()), 'avif')
    expect(read(nclx(1, 13), box('irot', 3), box('imir', 1))).toMatchObject({ icc: null, wide: false, turns: 3, mirror: 'columns' })
    expect(read(nclx(2, 2))).toMatchObject({ wide: false, turns: 0, mirror: null })
    expect(read(nclx(12, 13)).wide).toBe(true)
    expect(read(nclx(12, 13), box('colr', ...ascii('prof'), ...profile)).wide).toBe(false)
    expect(read(nclx(9, 16), box('colr', ...ascii('prof'), ...profile)).wide).toBe(true)
  })

  test('webp: steps over odd-sized chunks', () => {
    const le = (n: number) => u32(n).reverse()
    const webp = new Uint8Array([...ascii('RIFF'), ...le(0), ...ascii('WEBP'), ...ascii('VP8X'), ...le(3), 1, 2, 3, 0, ...ascii('ICCP'), ...le(profile.length), ...profile])
    expect([...readMetadata(webp, 'webp').icc!]).toEqual([...profile])
  })
})
