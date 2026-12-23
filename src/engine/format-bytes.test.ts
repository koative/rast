import { describe, expect, test } from 'bun:test'
import { formatBytes, savings } from './format-bytes'

describe('formatBytes', () => {
  test('thousands, three digits, no empty decimals', () => {
    const sizes: Array<[number, string]> = [[0, '0 B'], [812, '812 B'], [1_024, '1.02 KB'], [67_400, '67.4 KB'], [200_000, '200 KB'], [200_972, '201 KB'], [1_120_000, '1.12 MB'], [12_800_000, '12.8 MB'], [3e9, '3 GB']]
    for (const [bytes, text] of sizes) expect(formatBytes(bytes)).toBe(text)
  })

  test('rounding up rolls over to the next unit', () => {
    expect(formatBytes(999)).toBe('999 B')
    expect(formatBytes(999_499)).toBe('999 KB')
    expect(formatBytes(999_999)).toBe('1 MB')
  })

  test('past the last unit every digit is kept, and negative sizes keep the sign', () => {
    expect(formatBytes(1.234e15)).toBe('1234 TB')
    expect(formatBytes(-2_048)).toBe('-2.05 KB')
  })
})

describe('savings', () => {
  test('fraction smaller, negative when bigger', () => {
    expect(savings(1000, 70)).toBeCloseTo(0.93)
    expect(savings(1000, 1000)).toBe(0)
    expect(savings(1000, 1500)).toBeCloseTo(-0.5)
  })

  test('empty original yields 0 instead of NaN/Infinity', () => {
    expect(savings(0, 10)).toBe(0)
  })
})
