import { NAME } from '../brand.ts'
import type { FormatId } from './formats'

/**
 * A finished file can always be squeezed again, because the second round is judged against a copy that already lost
 * something. So results carry the maker's name where their format allows a comment, and the command line tool leaves
 * such files alone. About 40 bytes. JPEG XL has no such place outside a container and stays unmarked.
 */
const TEXT = [...NAME].map((c) => c.charCodeAt(0))

export const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
const u32le = (n: number) => u32(n).reverse()
const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0))
const at = (bytes: Uint8Array, offset: number, text: string) => ascii(text).every((c, i) => bytes[offset + i] === c)

export function crc32(bytes: Iterable<number>): number {
  let crc = ~0
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return ~crc >>> 0
}

export function join(...parts: (Uint8Array | number[] | string)[]): Uint8Array<ArrayBuffer> {
  const chunks = parts.map((part) => (typeof part === 'string' ? new TextEncoder().encode(part) : part))
  const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0))
  let offset = 0
  for (const part of chunks) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

/** WebP only allows extra chunks in its extended form, so a simple file gets the header that makes it one. */
function markWebp(bytes: Uint8Array, width: number, height: number, hasAlpha: boolean): Uint8Array<ArrayBuffer> {
  const extended = at(bytes, 12, 'VP8X')
  const size24 = (n: number) => u32le(n - 1).slice(0, 3)
  const header = extended ? [] : [...ascii('VP8X'), ...u32le(10), hasAlpha ? 0x10 : 0, 0, 0, 0, ...size24(width), ...size24(height)]
  const chunk = [...ascii('MADE'), ...u32le(TEXT.length), ...TEXT, ...(TEXT.length % 2 ? [0] : [])]
  const body = join(header, bytes.subarray(12), chunk)
  return join(ascii('RIFF'), u32le(4 + body.length), ascii('WEBP'), body)
}

export function mark(bytes: Uint8Array, format: FormatId, image: { width: number; height: number }, hasAlpha: boolean): Uint8Array {
  switch (format) {
    case 'jpeg': {
      // A comment after the JFIF header, which has to stay first.
      const start = bytes[2] === 0xff && bytes[3] === 0xe0 ? 4 + ((bytes[4] << 8) | bytes[5]) : 2
      return join(bytes.subarray(0, start), [0xff, 0xfe, 0, TEXT.length + 2, ...TEXT], bytes.subarray(start))
    }
    case 'png':
    case 'png-lossy': {
      const chunk = [...ascii('tEXtSoftware'), 0, ...TEXT]
      const end = bytes.length - 12
      if (!at(bytes, end + 4, 'IEND')) return bytes
      return join(bytes.subarray(0, end), u32(chunk.length - 4), chunk, u32(crc32(chunk)), bytes.subarray(end))
    }
    case 'webp':
      return markWebp(bytes, image.width, image.height, hasAlpha)
    case 'avif':
      // A box readers must skip.
      return join(bytes, u32(TEXT.length + 8), ascii('free'), TEXT)
    case 'jxl':
      return bytes
  }
}

/** Whether this engine made the file. The mark sits within the first or last few bytes. */
export function isMarked(bytes: Uint8Array): boolean {
  const ends = [bytes.subarray(0, 64), bytes.subarray(-64)]
  return ends.some((part) => String.fromCharCode(...part).includes(NAME))
}
