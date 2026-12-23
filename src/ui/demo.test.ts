import { expect, test } from 'bun:test'
import decodeAvif from '@jsquash/avif/decode.js'
import { sniff } from '../engine/sniff'
import { DEMO } from './demo'
import { byChance } from './chance'

const sample = (url: string) => Bun.file(`${import.meta.dir}/../../public/samples/${url.split('/').at(-1)}`)

test('the start page states the real sizes of the files it shows', async () => {
  expect(sample(DEMO.originalUrl).size).toBe(DEMO.bytes)
  for (const { url, bytes } of DEMO.files) {
    const file = sample(url)
    expect(file.size).toBe(bytes)
    const buffer = await file.arrayBuffer()
    expect(sniff(new Uint8Array(buffer))).toBe('avif')
    const { width, height } = (await decodeAvif(buffer))!
    expect({ width, height }).toEqual({ width: DEMO.width, height: DEMO.height })
  }
})

test('byChance is the odds of a coin doing at least as well', () => {
  expect(byChance(0, 4)).toBe(1)
  expect(byChance(2, 2)).toBe(0.25)
  expect(byChance(4, 5)).toBe(6 / 32)
  expect(byChance(5, 5)).toBe(1 / 32)
})
