import { beforeAll, describe, expect, test } from 'bun:test'
import { PATCH_SIZE } from './protocol'
import { sampleOf } from './sample'

beforeAll(() => {
  // Bun has no DOM ImageData; a structural stand-in is enough for a pixel copy.
  globalThis.ImageData ??= class {
    width: number
    height: number
    data: Uint8ClampedArray
    constructor(width: number, height: number) {
      this.width = width
      this.height = height
      this.data = new Uint8ClampedArray(width * height * 4)
    }
  } as unknown as typeof ImageData
})

/** Every pixel holds its own source block: x / 64 and y / 64 in red and green, and its place in the block in blue. */
function image(width: number, height: number): ImageData {
  const out = new ImageData(width, height)
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) out.data.set([x >> 6, y >> 6, (x & 63) ^ (y & 63), 255], i)
  }
  return out
}

/** Source block of every 64 px block of the sample, checking that blocks were copied whole. */
function blocks(sample: ImageData): string[] {
  const found: string[] = []
  for (let y = 0; y < sample.height; y += 64) {
    for (let x = 0; x < sample.width; x += 64) {
      const at = (dx: number, dy: number) => [...sample.data.subarray(((y + dy) * sample.width + x + dx) * 4, ((y + dy) * sample.width + x + dx) * 4 + 3)]
      const [bx, by, first] = at(0, 0)
      expect(first).toBe(0)
      expect(at(63, 5)).toEqual([bx, by, 63 ^ 5])
      found.push(`${bx},${by}`)
    }
  }
  return found
}

describe('sampleOf', () => {
  test('small images are searched whole', () => {
    expect(sampleOf(image(1000, 1000), { x: 0, y: 0, size: PATCH_SIZE })).toBeNull()
  })

  test('about 1 MP of whole, distinct blocks from all over the image, the detail among them', () => {
    const sample = sampleOf(image(4000, 3000), { x: 3300, y: 130, size: PATCH_SIZE })!
    expect(sample.width * sample.height).toBeWithin(800_000, 1_300_000)
    const found = blocks(sample)
    expect(new Set(found).size).toBe(found.length)
    // 3300..3492 x 130..322 covers these source blocks.
    for (const x of [51, 52, 53, 54]) for (const y of [2, 3, 4, 5]) expect(found).toContain(`${x},${y}`)
    const columns = found.map((b) => Number(b.split(',')[0]))
    expect(Math.min(...columns)).toBeLessThan(10)
    expect(Math.max(...columns)).toBeGreaterThan(50)
  })

  test('smaller images get a smaller sample, still a good part of them', () => {
    const sample = sampleOf(image(1536, 1024), { x: 500, y: 700, size: PATCH_SIZE })!
    expect((sample.width * sample.height) / (1536 * 1024)).toBeWithin(0.2, 0.35)
  })

  test('panoramas thinner than a tile', () => {
    const sample = sampleOf(image(12_000, 150), { x: 11_800, y: 0, size: 150 })!
    expect(sample.height).toBe(150)
    expect(sample.width).toBe(6 * 256)
  })
})
