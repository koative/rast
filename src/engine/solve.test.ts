import { describe, expect, test } from 'bun:test'
import type { Goal, LookId } from './formats'
import { solve, solveSampled, type Attempt, type Trials } from './solve'

const RANGE = { min: 1, max: 100 }
const look = (id: LookId): Goal => ({ kind: 'look', look: id })
const fit = (maxBytes: number): Goal => ({ kind: 'fit', maxBytes })

type Fn = (quality: number) => number
/** Doubles about every 15 steps up to 85, then every 8: the bend real encoders have near the top. */
const size: Fn = (q) => Math.round(4_000 * Math.exp(q * 0.045 + Math.max(0, q - 85) * 0.04))
const wobble = (curve: Fn, by: number): Fn => (q) => curve(q) + by * Math.sin(q * 2.4)

/** Trials over a synthetic encoder, listing every quality it was asked to encode. */
function encoder(score: Fn, bytes: Fn = size) {
  const calls: number[] = []
  const trials: Trials<Attempt> = {
    memo: new Map(),
    evaluate: async (quality) => {
      calls.push(quality)
      return { quality, bytes: bytes(quality), score: score(quality) }
    },
  }
  return { ...trials, calls }
}

const CURVES: Record<string, Fn> = {
  concave: (q) => 100 - 95 * Math.exp(-q / 38),
  'steep then flat': (q) => 100 - 120 * Math.exp(-q / 30),
  'kinked near the top': (q) => (q < 90 ? 30 + 52 * (q / 90) ** 0.6 : 82 + (q - 90)),
  convex: (q) => 95 * (q / 100) ** 3,
}

const lowest = (curve: Fn, score: number) => {
  for (let q = RANGE.min; q <= RANGE.max; q++) if (curve(q) >= score) return q
  return null
}

describe('solve for a look', () => {
  for (const [name, curve] of Object.entries(CURVES)) {
    test(`${name}: the exact lowest quality, all three looks within 12 encodes`, async () => {
      const e = encoder(curve)
      for (const [id, score] of [['stare', 80], ['flicker', 90], ['glance', 70]] as const) {
        const found = await solve(look(id), RANGE, e.evaluate, e.memo)
        expect(found).toMatchObject({ quality: lowest(curve, score)!, met: true })
      }
      expect(e.calls.length).toBeLessThanOrEqual(12)
    })
  }

  test('starting where the format usually lands confirms it in two encodes', async () => {
    const start = { flicker: 87, stare: 59, glance: 44 }
    const e = encoder(CURVES.concave)
    expect(await solve(look('stare'), { ...RANGE, start }, e.evaluate, e.memo)).toMatchObject({ quality: 60, met: true })
    expect(e.calls).toEqual([59, 60])
  })

  test('a wobbly curve still returns a measured attempt that meets the look, next to one that does not', async () => {
    for (const curve of Object.values(CURVES)) {
      for (const by of [0.4, 1.5, 4]) {
        const e = encoder(wobble(curve, by))
        const found = await solve(look('stare'), RANGE, e.evaluate, e.memo)
        expect(found.met).toBe(true)
        expect(found.score).toBeGreaterThanOrEqual(80)
        expect(e.memo.get(found.quality)).toMatchObject({ score: found.score, bytes: found.bytes })
        expect(e.memo.get(found.quality - 1)!.score).toBeLessThan(80)
        expect(e.calls.length).toBeLessThanOrEqual(10)
      }
    }
  })

  test('out of reach: the best attempt, not met, and the other looks reuse what was measured', async () => {
    const e = encoder((q) => Math.min(66, 40 + q * 0.5), (q) => 1_000 + Math.min(q, 52))
    const found = await solve(look('stare'), RANGE, e.evaluate, e.memo)
    expect(found).toMatchObject({ score: 66, met: false })
    expect(e.calls.length).toBeLessThanOrEqual(4)
    const spent = e.calls.length
    expect((await solve(look('flicker'), RANGE, e.evaluate, e.memo)).met).toBe(false)
    expect(e.calls.length).toBe(spent)
  })

  test('an easy image goes down to the lowest quality', async () => {
    const e = encoder(() => 95)
    expect(await solve(look('stare'), RANGE, e.evaluate, e.memo)).toMatchObject({ quality: 1, met: true })
    expect(e.calls.length).toBeLessThanOrEqual(3)
  })

  test('no quality is ever encoded twice', async () => {
    const e = encoder(wobble(CURVES.concave, 1.5))
    for (const id of ['stare', 'flicker', 'glance'] as const) await solve(look(id), RANGE, e.evaluate, e.memo)
    expect(new Set(e.calls).size).toBe(e.calls.length)
  })
})

describe('solve for a byte limit', () => {
  test('the best score that fits, exactly at the limit included', async () => {
    for (const quality of [12, 40, 75, 93]) {
      for (const slackBytes of [0, 10]) {
        const e = encoder(CURVES.concave)
        const found = await solve(fit(size(quality) + slackBytes), RANGE, e.evaluate, e.memo)
        expect(found).toMatchObject({ quality, met: true })
        expect(e.calls.length).toBeLessThanOrEqual(7)
      }
    }
  })

  test('a generous limit takes the highest quality', async () => {
    const e = encoder(CURVES.concave)
    expect(await solve(fit(1e9), RANGE, e.evaluate, e.memo)).toMatchObject({ quality: 100, met: true })
  })

  test('when even the lowest quality is too large, the smallest attempt comes back as not met', async () => {
    const e = encoder(CURVES.concave)
    expect(await solve(fit(100), RANGE, e.evaluate, e.memo)).toMatchObject({ quality: 1, bytes: size(1), met: false })
  })
})

test('a quality goal encodes that quality once', async () => {
  const e = encoder(CURVES.concave)
  expect(await solve({ kind: 'quality', quality: 33 }, RANGE, e.evaluate, e.memo)).toMatchObject({ quality: 33, met: true })
  expect(e.calls).toEqual([33])
})

describe('solveSampled', () => {
  const RATIO = 12
  const full = (curve: Fn) => encoder(curve, (q) => size(q) * RATIO * 1.2)

  test('a sample that is off is corrected on the full image: met is truthful, and little is left on the table', async () => {
    for (const curve of Object.values(CURVES)) {
      for (const off of [-3, -0.5, 0, 0.5, 3]) {
        for (const by of [0, 0.4]) {
          const real = wobble((q) => curve(q) + off * (1 - q / 130), by)
          const s = encoder(curve)
          const f = full(real)
          for (const [id, score] of [['stare', 80], ['flicker', 90], ['glance', 70]] as const) {
            const found = await solveSampled(look(id), RANGE, s, f, RATIO)
            expect(found.score).toBe(real(found.quality))
            expect(found.met).toBe(found.score >= score)
            expect(found.met).toBe(lowest(real, score) !== null)
            // Less than a point above the score, or the quality below was measured and falls short.
            const lower = f.memo.get(found.quality - 1)
            if (found.met && !(lower && lower.score < score)) expect(found.score).toBeLessThan(score + 1)
          }
          expect(f.calls.length).toBeLessThanOrEqual(8)
        }
      }
    }
  })

  test('a sample that tells the truth takes one full encode per look', async () => {
    const f = full(CURVES.concave)
    for (const id of ['stare', 'flicker', 'glance'] as const) await solveSampled(look(id), RANGE, encoder(CURVES.concave), f, RATIO)
    expect(f.calls).toHaveLength(3)
  })

  test('a met result far above the look, left from another look, is not settled for', async () => {
    const f = full((q) => CURVES.concave(q) - 6)
    await solveSampled(look('flicker'), RANGE, encoder(CURVES.concave), f, RATIO)
    const found = await solveSampled(look('glance'), RANGE, encoder((q) => CURVES.concave(q) + (q > 50 ? 5 : 0)), f, RATIO)
    expect(found.met).toBe(true)
    expect(found.score).toBeLessThan(72)
  })

  test('out of reach costs one full encode, for all looks together', async () => {
    const s = encoder((q) => Math.min(66, 40 + q * 0.5))
    const f = full((q) => Math.min(64, 40 + q * 0.5))
    for (const id of ['stare', 'flicker', 'glance'] as const) {
      expect(await solveSampled(look(id), RANGE, s, f, RATIO)).toMatchObject({ score: 64, met: false })
    }
    expect(f.calls).toEqual([100])
  })

  test('a sample that passes where the full image never does keeps climbing to the end, then reports it', async () => {
    const f = full(() => 60)
    expect(await solveSampled(look('stare'), RANGE, encoder(CURVES.concave), f, RATIO)).toMatchObject({ met: false })
    expect(f.calls).toContain(100)
  })

  test('a byte limit holds for the full file and is used to within 5%', async () => {
    for (const limit of [300_000, 1_000_000, 3_000_000]) {
      const f = full(CURVES.concave)
      const found = await solveSampled(fit(limit), RANGE, encoder(CURVES.concave), f, RATIO)
      expect(found.met).toBe(true)
      expect(found.bytes).toBeLessThanOrEqual(limit)
      expect(found.bytes).toBeGreaterThan(limit * 0.94)
      expect(f.calls.length).toBeLessThanOrEqual(3)
    }
  })

  test('an impossible byte limit returns the smallest full file', async () => {
    const f = full(CURVES.concave)
    const found = await solveSampled(fit(100), RANGE, encoder(CURVES.concave), f, RATIO)
    expect(found).toMatchObject({ quality: 1, met: false })
  })
})
