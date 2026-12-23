import { describe, expect, test } from 'bun:test'
import '../../cli/compress'
import { FORMATS } from './formats'
import { isMarked, mark } from './mark'
import { encodePixels } from './worker/encode'

const DECODERS = {
  jpeg: () => import('@jsquash/jpeg/decode.js'),
  webp: () => import('@jsquash/webp/decode.js'),
  avif: () => import('@jsquash/avif/decode.js'),
  png: () => import('@jsquash/png/decode.js'),
  'png-lossy': () => import('@jsquash/png/decode.js'),
}

function picture(hasAlpha: boolean): ImageData {
  const image = new ImageData(33, 21)
  for (let i = 0; i < 33 * 21; i++) image.data.set([i % 251, (i * 7) % 251, 90, hasAlpha && i % 3 === 0 ? 40 : 255], i * 4)
  return image
}

describe('mark', () => {
  for (const { id } of FORMATS.filter((f) => f.id !== 'jxl')) {
    for (const hasAlpha of [false, true]) {
      test(`${id}${hasAlpha ? ' with transparency' : ''}: results are recognised and still decode`, async () => {
        const file = await (await encodePixels(picture(hasAlpha), id, 80, hasAlpha)).arrayBuffer()
        expect(isMarked(new Uint8Array(file))).toBe(true)
        const decoded = (await (await DECODERS[id as keyof typeof DECODERS]()).default(file))!
        expect([decoded.width, decoded.height]).toEqual([33, 21])
        const keepsAlpha = hasAlpha && id !== 'jpeg'
        expect(decoded.data[3] < 255).toBe(keepsAlpha)
      })
    }
  }

  test('webp: the sizes in the file add up', async () => {
    const file = new Uint8Array(await (await encodePixels(picture(false), 'webp', 80, false)).arrayBuffer())
    const view = new DataView(file.buffer)
    expect(view.getUint32(4, true)).toBe(file.length - 8)
    const chunks: string[] = []
    let at = 12
    while (at < file.length) {
      chunks.push(String.fromCharCode(...file.subarray(at, at + 4)))
      const size = view.getUint32(at + 4, true)
      at += 8 + size + (size % 2)
    }
    expect(at).toBe(file.length)
    expect(chunks).toEqual(['VP8X', 'VP8 ', 'MADE'])
  })

  test('other files are not', () => {
    expect(isMarked(new Uint8Array(200))).toBe(false)
    expect(isMarked(mark(new Uint8Array([0xff, 0x0a]), 'jxl', { width: 1, height: 1 }, false))).toBe(false)
  })
})
