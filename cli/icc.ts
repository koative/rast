// Finds the colour profile in each kind of file, for the decoders that ignore it.
import { inflateSync } from 'node:zlib'
import { boxProfile, text, viewOf } from '../src/engine/color.ts'
import type { SourceType } from '../src/engine/sniff.ts'

interface Metadata {
  icc: Uint8Array | null
  /** Wide or HDR colours announced without a profile, which nothing here converts. */
  wide?: boolean
  /** How an AVIF's pixels still have to be turned: quarter turns to the left, then swapped top-bottom or left-right. */
  turns?: number
  mirror?: 'rows' | 'columns' | null
}

function jpegProfile(bytes: Uint8Array): Uint8Array | null {
  const view = viewOf(bytes)
  const parts: { order: number; data: Uint8Array }[] = []
  // Segments run up to the scan data (SOS).
  for (let at = 2; at + 4 <= bytes.length && bytes[at] === 0xff && bytes[at + 1] !== 0xda; at += 2 + view.getUint16(at + 2)) {
    if (bytes[at + 1] === 0xe2 && text(bytes, at + 4, 11) === 'ICC_PROFILE') {
      parts.push({ order: bytes[at + 16], data: bytes.subarray(at + 18, at + 2 + view.getUint16(at + 2)) })
    }
  }
  return parts.length > 0 ? Buffer.concat(parts.sort((a, b) => a.order - b.order).map((p) => p.data)) : null
}

function pngMetadata(bytes: Uint8Array): Metadata {
  const view = viewOf(bytes)
  const found: Metadata = { icc: null }
  for (let at = 8; at + 12 <= bytes.length; at += 12 + view.getUint32(at)) {
    const type = text(bytes, at + 4, 4)
    if (type === 'IDAT') break
    if (type === 'iCCP') {
      const data = bytes.subarray(at + 8, at + 8 + view.getUint32(at))
      // Name, a zero, one byte for the method, then zlib data.
      found.icc = inflateSync(data.subarray(data.indexOf(0) + 2))
    }
  }
  return found
}

function webpMetadata(bytes: Uint8Array): Metadata {
  const view = viewOf(bytes)
  const found: Metadata = { icc: null }
  for (let at = 12; at + 8 <= bytes.length; ) {
    const type = text(bytes, at, 4)
    const size = view.getUint32(at + 4, true)
    if (type === 'ICCP') found.icc = bytes.subarray(at + 8, at + 8 + size)
    at += 8 + size + (size % 2)
  }
  return found
}

// shortcut: takes the first turn and colour box in the file; follow the item's own list if a file ever has several.
function boxMetadata(bytes: Uint8Array): Metadata {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const small = (type: string) => {
    const at = file.indexOf(`\0\0\0\x09${type}`, 0, 'latin1')
    return at < 0 ? null : bytes[at + 8]
  }
  const icc = boxProfile(bytes)
  const colours = file.indexOf('colrnclx', 0, 'latin1')
  const [primaries, transfer] = colours < 0 ? [1, 1] : [file.readUInt16BE(colours + 8), file.readUInt16BE(colours + 10)]
  // 16 and 18 are the HDR curves; 1 and 2 mean sRGB's primaries or none given.
  const wide = transfer === 16 || transfer === 18 || (!icc && primaries > 2)
  const mirror = small('imir')
  return { icc, wide, turns: (small('irot') ?? 0) & 3, mirror: mirror === null ? null : mirror & 1 ? 'columns' : 'rows' }
}

/** Turns and mirrors the pixels as the file asks; the AVIF decoder hands them over as stored. */
export function orient(image: ImageData, { turns = 0, mirror = null }: Pick<Metadata, 'turns' | 'mirror'>): ImageData {
  if (turns === 0 && !mirror) return image
  const from = new Uint32Array(image.data.buffer, image.data.byteOffset, image.width * image.height)
  const [width, height] = turns % 2 ? [image.height, image.width] : [image.width, image.height]
  const turned = new ImageData(width, height)
  const to = new Uint32Array(turned.data.buffer)
  for (let i = 0; i < to.length; i++) {
    const x = mirror === 'columns' ? width - 1 - (i % width) : i % width
    const y = mirror === 'rows' ? height - 1 - Math.floor(i / width) : Math.floor(i / width)
    const [sx, sy] = [[x, y], [image.width - 1 - y, x], [image.width - 1 - x, image.height - 1 - y], [y, image.height - 1 - x]][turns]
    to[i] = from[sy * image.width + sx]
  }
  return turned
}

export function readMetadata(bytes: Uint8Array, type: SourceType): Metadata {
  switch (type) {
    case 'jpeg':
      return { icc: jpegProfile(bytes) }
    case 'png':
      return pngMetadata(bytes)
    case 'webp':
      return webpMetadata(bytes)
    case 'avif':
      return boxMetadata(bytes)
    // A HEIC comes out of its decoder converted already (decode.ts).
    default:
      return { icc: null }
  }
}
