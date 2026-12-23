// Browsers convert embedded colour profiles while decoding; the wasm decoders ignore them. Without this, a
// Display P3 photo (every recent phone and Mac screenshot) would come out washed out.

export const text = (bytes: Uint8Array, at: number, length: number) => String.fromCharCode(...bytes.subarray(at, at + length))
export const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

/** The profile of an AVIF or HEIC. */
export function boxProfile(bytes: Uint8Array): Uint8Array | null {
  const c = 'c'.charCodeAt(0)
  let at = bytes.indexOf(c)
  while (at >= 0 && text(bytes, at, 8) !== 'colrprof') at = bytes.indexOf(c, at + 1)
  return at < 4 ? null : bytes.subarray(at + 8, at - 4 + viewOf(bytes).getUint32(at - 4))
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
  if (new TextDecoder('latin1').decode(icc).replaceAll('\0', '').includes('sRGB')) return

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
