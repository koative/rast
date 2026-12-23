// Browsers convert embedded colour profiles while decoding; the wasm decoders ignore them. Without this, a
// Display P3 photo (every recent phone and Mac screenshot) would come out washed out.
import { inflateSync } from 'node:zlib'
import type { SourceType } from '../src/engine/sniff.ts'

interface Metadata {
  icc: Uint8Array | null
  animated: boolean
  /** Wide or HDR colours announced without a profile, which nothing here converts. */
  wide?: boolean
  /** How an AVIF's pixels still have to be turned: quarter turns to the left, then swapped top-bottom or left-right. */
  turns?: number
  mirror?: 'rows' | 'columns' | null
}

const text = (bytes: Uint8Array, at: number, length: number) => String.fromCharCode(...bytes.subarray(at, at + length))
const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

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
  const found: Metadata = { icc: null, animated: false }
  for (let at = 8; at + 12 <= bytes.length; at += 12 + view.getUint32(at)) {
    const type = text(bytes, at + 4, 4)
    if (type === 'IDAT') break
    if (type === 'acTL') found.animated = true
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
  const found: Metadata = { icc: null, animated: false }
  for (let at = 12; at + 8 <= bytes.length; ) {
    const type = text(bytes, at, 4)
    const size = view.getUint32(at + 4, true)
    if (type === 'ANIM') found.animated = true
    if (type === 'ICCP') found.icc = bytes.subarray(at + 8, at + 8 + size)
    at += 8 + size + (size % 2)
  }
  return found
}

function boxProfile(bytes: Uint8Array): Uint8Array | null {
  const at = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).indexOf('colrprof', 0, 'latin1')
  return at < 4 ? null : bytes.subarray(at + 8, at - 4 + viewOf(bytes).getUint32(at - 4))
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
  return { icc, animated: false, wide, turns: (small('irot') ?? 0) & 3, mirror: mirror === null ? null : mirror & 1 ? 'columns' : 'rows' }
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
      return { icc: jpegProfile(bytes), animated: false }
    case 'png':
      return pngMetadata(bytes)
    case 'webp':
      return webpMetadata(bytes)
    case 'avif':
      return boxMetadata(bytes)
    case 'heic':
      return { icc: boxProfile(bytes), animated: false }
    default:
      return { icc: null, animated: false }
  }
}

/** Linear light for each 8-bit value, from a 'curv' or 'para' tag. */
function toneCurve(view: DataView, at: number): Float64Array {
  const fixed = (i: number) => view.getInt32(at + 12 + i * 4) / 65536
  let curve: (x: number) => number
  if (view.getUint32(at) === 0x70617261) {
    const kind = view.getUint16(at + 8)
    const [g, a, b, c, d, e, f] = Array.from({ length: [1, 3, 4, 5, 7][kind] ?? 0 }, (_, i) => fixed(i))
    if (g === undefined) throw new Error('unknown tone curve in its colour profile')
    if (kind === 0) curve = (x) => x ** g
    else if (kind === 1) curve = (x) => (x >= -b / a ? (a * x + b) ** g : 0)
    else if (kind === 2) curve = (x) => (x >= -b / a ? (a * x + b) ** g + c : c)
    else curve = (x) => (x >= d ? (a * x + b) ** g + (e ?? 0) : c * x + (f ?? 0))
  } else {
    const count = view.getUint32(at + 8)
    if (count === 0) curve = (x) => x
    else if (count === 1) curve = (x) => x ** (view.getUint16(at + 12) / 256)
    else {
      curve = (x) => {
        const place = x * (count - 1)
        const low = Math.min(count - 2, Math.floor(place))
        const [from, to] = [view.getUint16(at + 12 + low * 2), view.getUint16(at + 14 + low * 2)]
        return (from + (to - from) * (place - low)) / 65535
      }
    }
  }
  return Float64Array.from({ length: 256 }, (_, i) => curve(i / 255))
}

/** Profile connection space (XYZ, D50) to linear sRGB. */
const XYZ_TO_SRGB = [
  [3.1338561, -1.6168667, -0.4906146],
  [-0.9787684, 1.9161415, 0.033454],
  [0.0719453, -0.2289914, 1.4052427],
]
const STEPS = 16384

/** Converts the pixels in place. Colours outside sRGB are clipped, as browsers do on an sRGB canvas. */
export function convertToSrgb(image: ImageData, icc: Uint8Array): void {
  const view = viewOf(icc)
  const space = text(icc, 16, 4)
  // Grey profiles are close to sRGB's own curve, and the decoders hand their pixels back as plain RGB.
  if (space === 'GRAY') return
  if (space !== 'RGB ') throw new Error(`its colours are ${space.trim()}, not RGB`)
  if (Buffer.from(icc).toString('latin1').replaceAll('\0', '').includes('sRGB')) return

  const tags = new Map<string, number>()
  for (let i = 0; i < view.getUint32(128); i++) tags.set(text(icc, 132 + i * 12, 4), view.getUint32(136 + i * 12))
  const tag = (name: string) => {
    const at = tags.get(name)
    if (at === undefined) throw new Error('its colour profile is not a simple RGB one: convert the image to sRGB first')
    return at
  }
  const curves = ['rTRC', 'gTRC', 'bTRC'].map((name) => toneCurve(view, tag(name)))
  const columns = ['rXYZ', 'gXYZ', 'bXYZ'].map((name) => [0, 1, 2].map((i) => view.getInt32(tag(name) + 8 + i * 4) / 65536))
  const matrix = XYZ_TO_SRGB.map((row) => columns.map((column) => row[0] * column[0] + row[1] * column[1] + row[2] * column[2]))
  const encode = Uint8Array.from({ length: STEPS + 1 }, (_, i) => {
    const x = i / STEPS
    return Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055))
  })

  const { data } = image
  for (let i = 0; i < data.length; i += 4) {
    const r = curves[0][data[i]]
    const g = curves[1][data[i + 1]]
    const b = curves[2][data[i + 2]]
    for (let c = 0; c < 3; c++) {
      const value = matrix[c][0] * r + matrix[c][1] * g + matrix[c][2] * b
      data[i + c] = encode[Math.round(Math.min(1, Math.max(0, value)) * STEPS)]
    }
  }
}
