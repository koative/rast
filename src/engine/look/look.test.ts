import { beforeAll, describe, expect, test } from 'bun:test'
import { createScorer, initLook } from './index'

let module: WebAssembly.Module
beforeAll(async () => {
  module = await WebAssembly.compile(await Bun.file(new URL('./look.wasm', import.meta.url)).arrayBuffer())
  await initLook(module)
})

type Paint = (x: number, y: number) => readonly [number, number, number]

/** Values are truncated to whole numbers, as in the reference tool's generators. */
function paint(width: number, height: number, color: Paint, alpha = 255): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const [r, g, b] = color(i % width, Math.floor(i / width))
    rgba.set([Math.trunc(r), Math.trunc(g), Math.trunc(b), alpha], i * 4)
  }
  return rgba
}

const grey = (value: number): Paint => () => [value, value, value]

/** Smooth shapes with fine texture, somewhat like a photo. */
const scene: Paint = (x, y) => {
  const wave = 128 + 70 * Math.sin(x / 23) * Math.cos(y / 31)
  const grain = ((x * 7919 + y * 104729) % 23) - 11
  return [wave + grain, wave * 0.8 + 30 + grain, 200 - wave * 0.5 + grain]
}

/** `scene` with noise of a given strength. */
const noisy = (strength: number): Paint => (x, y) => {
  const noise = ((((x * 73856093) ^ (y * 19349663)) >>> 3) % 201) / 100 - 1
  const [r, g, b] = scene(x, y)
  return [r + noise * strength, g + noise * strength, b + noise * strength]
}

function score(original: Uint8ClampedArray, changed: Uint8ClampedArray, width: number, height: number): number {
  const scorer = createScorer(original, width, height)
  const result = scorer.score(changed)
  scorer.free()
  return result
}

/** The 8×8 box blur of the reference tool's test images. */
function boxBlur(source: Uint8ClampedArray, size: number): Uint8ClampedArray {
  const clamp = (v: number) => Math.min(size - 1, Math.max(0, v))
  return paint(size, size, (x, y) => {
    let sum = 0
    for (let dy = -4; dy < 4; dy++) {
      for (let dx = -4; dx < 4; dx++) sum += source[(clamp(y + dy) * size + clamp(x + dx)) * 4]!
    }
    return [sum / 64, sum / 64, sum / 64]
  })
}

describe('score', () => {
  test.each([
    [640, 480],
    [201, 167],
    [128, 128],
    [30, 20],
  ])('identical images score 100 (%i×%i)', (width, height) => {
    const image = paint(width, height, scene)
    expect(score(image, image, width, height)).toBe(100)
  })

  // Scores of the original C++ tool, published with fast-ssim2 (src/reference_data.rs).
  describe('matches the reference tool', () => {
    const gradient = paint(64, 64, (x) => [(x * 255) / 63, (x * 255) / 63, (x * 255) / 63])
    const edge = paint(64, 64, (x) => (x < 32 ? [0, 0, 0] : [255, 255, 255]))
    const flat = (size: number, value: number) => paint(size, size, grey(value))
    test.each([
      ['grey +10, 32×32', 32, flat(32, 128), flat(32, 138), 96.5311],
      ['grey +1, 128×128', 128, flat(128, 128), flat(128, 129), 96.7892],
      ['grey +5, 128×128', 128, flat(128, 128), flat(128, 133), 88.5407],
      ['grey +10, 256×256', 256, flat(256, 128), flat(256, 138), 80.2915],
      ['grey +50, 256×256', 256, flat(256, 128), flat(256, 178), -0.3909],
      ['gradient to flat', 64, gradient, flat(64, 128), -64.5687],
      ['gradient, blurred', 64, gradient, boxBlur(gradient, 64), 94.3409],
      ['edge, blurred', 64, edge, boxBlur(edge, 64), 24.2733],
    ])('%s', (_name, size, original, changed, expected) => {
      expect(Math.abs(score(original, changed, size, size) - expected)).toBeLessThan(0.2)
    })

    // From fast-ssim2's own comparison, which gives the published scores above to four decimals.
    test.each([
      [2, 92.3301],
      [4, 84.7376],
      [8, 67.3111],
      [16, 32.4835],
    ])('noise of strength %d', (strength, expected) => {
      const actual = score(paint(640, 480, scene), paint(640, 480, noisy(strength)), 640, 480)
      expect(Math.abs(actual - expected)).toBeLessThan(0.05)
    })
  })

  test('falls as distortion grows', () => {
    const scorer = createScorer(paint(320, 240, scene), 320, 240)
    const scores = [0, 2, 4, 8, 16, 32, 64].map((strength) => scorer.score(paint(320, 240, noisy(strength))))
    scorer.free()
    expect(scores).toEqual(scores.toSorted((a, b) => b - a))
    expect(new Set(scores).size).toBe(scores.length)
  })

  test('is the same every time, also from a new scorer', () => {
    const [original, changed] = [paint(320, 240, scene), paint(320, 240, noisy(9))]
    const scorer = createScorer(original, 320, 240)
    const first = scorer.score(changed)
    scorer.diffMap(changed)
    expect(scorer.score(changed)).toBe(first)
    scorer.free()
    expect(score(original, changed, 320, 240)).toBe(first)
  })

  test('ignores alpha', () => {
    expect(score(paint(80, 80, scene), paint(80, 80, scene, 0), 80, 80)).toBe(100)
  })

  test.each([
    [1, 1],
    [3, 2],
    [7, 7],
    [8, 8],
    [1, 300],
    [300, 5],
    [128, 127],
  ])('small images work (%i×%i)', (width, height) => {
    const [black, white] = [paint(width, height, grey(0)), paint(width, height, grey(255))]
    const scorer = createScorer(black, width, height)
    expect(scorer.score(black)).toBe(100)
    expect(scorer.score(white)).toBeLessThan(50)
    const map = scorer.diffMap(white)
    expect([map.width, map.height, map.data.length]).toEqual([
      Math.ceil(width / 8),
      Math.ceil(height / 8),
      Math.ceil(width / 8) * Math.ceil(height / 8),
    ])
    scorer.free()
  })

  test('rejects pixels of another size and use after free', () => {
    const image = paint(16, 16, scene)
    expect(() => createScorer(image, 16, 15)).toThrow(RangeError)
    expect(() => createScorer(new Uint8ClampedArray(), 0, 0)).toThrow(RangeError)
    const scorer = createScorer(image, 16, 16)
    expect(() => scorer.score(new Uint8ClampedArray(4))).toThrow(RangeError)
    scorer.free()
    scorer.free()
    expect(() => scorer.score(image)).toThrow('freed')
  })
})

describe('diffMap', () => {
  test('is empty for identical images', () => {
    const image = paint(200, 120, scene)
    const scorer = createScorer(image, 200, 120)
    expect(scorer.diffMap(image).data.every((v) => v === 0)).toBe(true)
    scorer.free()
  })

  test('lights up where the damage is, and only there', () => {
    const inside = (x: number, y: number) => x >= 320 && x < 480 && y >= 160 && y < 320
    const changed = paint(640, 480, (x, y) => (inside(x, y) ? noisy(60) : scene)(x, y))
    const scorer = createScorer(paint(640, 480, scene), 640, 480)
    const { data, width } = scorer.diffMap(changed)
    scorer.free()
    // Beyond the damage the metric itself reaches out by its blur on the coarser scales.
    const reach = 80
    let [darkestInside, brightestFar] = [255, 0]
    data.forEach((value, i) => {
      const [x, y] = [(i % width) * 8, Math.floor(i / width) * 8]
      if (x >= 336 && x < 464 && y >= 176 && y < 304) darkestInside = Math.min(darkestInside, value)
      if (x < 320 - reach || x >= 480 + reach || y < 160 - reach || y >= 320 + reach) brightestFar = Math.max(brightestFar, value)
    })
    expect(darkestInside).toBeGreaterThan(200)
    expect(brightestFar).toBe(0)
  })
})

test('memory is reused after free', async () => {
  // The scorer does not expose its memory, so this drives the same wasm directly.
  const { memory, ...look } = (await WebAssembly.instantiate(module)).exports as unknown as {
    memory: WebAssembly.Memory
    alloc(n: number): number
    dealloc(p: number, n: number): void
    create(p: number, w: number, h: number): number
    destroy(l: number): void
    score(l: number, p: number): number
    diff_map(l: number, p: number, out: number): void
  }
  const round = (width: number, height: number) => {
    const bytes = width * height * 4
    const cells = Math.ceil(width / 8) * Math.ceil(height / 8)
    const [rgba, out] = [look.alloc(bytes), look.alloc(cells)]
    const scorer = look.create(rgba, width, height)
    look.score(scorer, rgba)
    look.diff_map(scorer, rgba, out)
    look.destroy(scorer)
    look.dealloc(rgba, bytes)
    look.dealloc(out, cells)
  }
  for (let i = 0; i < 3; i++) round(500, 400)
  const settled = memory.buffer.byteLength
  for (let i = 0; i < 40; i++) round(500 - (i % 7) * 31, 400 - (i % 5) * 17)
  expect(memory.buffer.byteLength).toBe(settled)
})
