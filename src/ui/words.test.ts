import { describe, expect, test } from 'bun:test'
import type { FormatId, Goal } from '../engine/formats'
import type { ImageEntry, Variant } from '../state/types'
import { STILL } from './thread'
import { finishedWords, shownScore, smaller, stageWords } from './words'

const file = (format: FormatId, goal: Goal, score: number, met = true) =>
  ({ key: `${format}~${goal.kind}`, spec: { format, goal }, status: 'done', score, met, bytes: 50_000 }) as Variant
const photo = (more: Partial<ImageEntry> = {}) => ({ name: 'a.jpg', width: 100, height: 100, bytes: 200_000, hasAlpha: false, pinned: null, ...more }) as ImageEntry
const goal = file('avif', { kind: 'look', look: 'stare' }, 81)
const say = (more: Partial<Parameters<typeof stageWords>[0]>) =>
  stageWords({ image: photo(), file: goal, goal, look: 'stare', maxBytes: null, moment: STILL, showOriginal: false, more: false, ...more })

describe('the sentence under the photo', () => {
  test('names the look the file reaches', () => expect(say({})).toStartWith('Stareproof.'))
  test('never calls a file that misses the look by its name', () => {
    const missed = file('png-lossy', { kind: 'look', look: 'stare' }, 64, false)
    expect(say({ file: missed, goal: missed })).toBe('No PNG-8 file reaches Stareproof. This is the closest.')
  })
  test('names the look of a stricter ready file, and calls a quality above the catch too large', () => {
    expect(say({ file: { ...file('avif', { kind: 'look', look: 'flicker' }, 91), key: 'avif~flicker' } })).toStartWith('Flickerproof.')
    expect(say({ file: file('avif', { kind: 'quality', quality: 95 }, 93) })).toStartWith('Larger than it has to be.')
  })
  test('says how bad it is past the look', () => {
    const past = { ...STILL, past: true }
    const at = (score: number) => say({ moment: past, file: file('avif', { kind: 'quality', quality: 30 }, score) })
    expect(at(72)).toContain('Nothing looks wrong')
    expect(at(55)).toContain('People will notice')
    expect(at(20)).toContain('Plainly worse')
  })
  test('warns when the format drops the transparency', () => {
    const jpeg = file('jpeg', { kind: 'look', look: 'stare' }, 81)
    expect(say({ image: photo({ hasAlpha: true }), file: jpeg, goal: jpeg })).toBe('JPG can’t keep the transparency.')
  })
  test('is not final while other formats are still being tried, unless this one was chosen', () => {
    expect(say({ left: ['webp', 'jpeg'] })).toBe('Best so far. WebP and JPG may still come out smaller.')
    expect(say({ left: ['webp'], image: photo({ pinned: goal.key }) })).toStartWith('Stareproof.')
    expect(say({ file: null, left: ['webp'] })).toStartWith('Looking for')
  })
  test('with a byte limit it says whether the loss shows', () => {
    const fit = (score: number, met = true) => {
      const made = file('avif', { kind: 'fit', maxBytes: 100_000 }, score, met)
      return say({ file: made, goal: made, maxBytes: 100_000 })
    }
    expect(fit(81)).toStartWith('Fits your 100 KB limit. No visible difference')
    expect(fit(72)).toStartWith('Fits your 100 KB limit. Nothing looks wrong')
    expect(fit(55)).toContain('up close it shows')
    expect(fit(20, false)).toContain('can’t get under 100 KB')
  })
  test('tells a kept original from one nothing could beat', () => {
    expect(say({ file: null, image: photo({ pinned: 'original' }) })).toStartWith('You kept the original.')
    expect(say({ file: null })).toStartWith('Nothing smaller looks the same')
  })
})

test('sizes and scores are never rounded in our favour', () => {
  expect(shownScore(79.9)).toBe(79)
  expect(smaller(1000, 996)).toBe('the same size')
  expect(smaller(1000, 1040)).toBe('4% larger')
  expect(smaller(1_000_000, 4000)).toBe('99.6% smaller')
})

test('a finished download says what it came to', () => {
  expect(finishedWords({ images: 12, files: 12, before: 9_000_000, after: 2_000_000, folder: null })).toBe('Downloaded 12 images, 7 MB lighter.')
  expect(finishedWords({ images: 1, files: 4, before: 500_000, after: 500_000, folder: 'site' })).toBe('Saved 1 image, 4 files in “site”.')
})
