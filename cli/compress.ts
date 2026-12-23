// The browser's engine on Node and Bun: same encoders, same search, same judge. Only reading images differs.
import { readFile } from 'node:fs/promises'
import { convertToSrgb } from '../src/engine/color.ts'
import { readCredits, type Credits } from '../src/engine/credits.ts'
import { canKeep, FORMATS, formatsFor, getFormat, getLook, LIMIT_LOOK, outputSize, type FormatId, type Goal, type Resize } from '../src/engine/formats.ts'
import { isMarked } from '../src/engine/mark.ts'
import { initLook } from '../src/engine/look/index.ts'
import { isAnimated, sniff, type SourceType } from '../src/engine/sniff.ts'
import { solve, solveSampled, type Attempt } from '../src/engine/solve.ts'
import { decodePixels, detailRect, hasAnyAlpha } from '../src/engine/worker/decode.ts'
import { encodePixels } from '../src/engine/worker/encode.ts'
import { Judge } from '../src/engine/worker/judge.ts'
import { sampleOf } from '../src/engine/worker/sample.ts'
import { orient, readMetadata } from './icc.ts'

// Neither Node nor Bun has one, and the codecs bring a stand-in that lacks the size-only form.
globalThis.ImageData = class {
  readonly colorSpace = 'srgb'
  readonly data: Uint8ClampedArray
  readonly width: number
  readonly height: number
  constructor(first: Uint8ClampedArray | number, second: number, third?: number) {
    this.data = typeof first === 'number' ? new Uint8ClampedArray(first * second * 4) : first
    this.width = typeof first === 'number' ? first : second
    this.height = typeof first === 'number' ? second : (third ?? first.length / 4 / second)
  }
} as unknown as typeof ImageData

// The codecs load their wasm with fetch(), which Node refuses for files.
const webFetch = globalThis.fetch
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = input instanceof Request ? input.url : String(input)
  if (!url.startsWith('file:')) return webFetch(input, init)
  return new Response(await readFile(new URL(url)), { headers: { 'content-type': 'application/wasm' } })
}) as typeof fetch

export interface Job {
  file: string
  /** 'auto': the best of the everyday formats. 'same': the format it already has. */
  formats: FormatId[] | 'auto' | 'same'
  goal: Goal
  resize: Resize
  /** Smaller widths to make as well. */
  widths: number[]
}

export interface Output {
  /** null: the original is kept, because nothing beat it. */
  format: FormatId | null
  /** Set on the extra widths only. */
  resizedTo: number | null
  width: number
  height: number
  bytes: Uint8Array
  quality: number | null
  score: number
  met: boolean
}

export interface Compressed {
  width: number
  height: number
  sourceBytes: number
  outputs: Output[]
}

/** Everyday formats every current browser shows. Lossless PNG is left out: it is slow and PNG-8 beats it. */
const AUTO = FORMATS.filter((f) => f.defaultEnabled && f.quality).map((f) => f.id)

const SAME: Record<SourceType, FormatId[]> = {
  jpeg: ['jpeg'],
  heic: ['jpeg'],
  webp: ['webp'],
  avif: ['avif'],
  jxl: ['jxl'],
  png: ['png-lossy', 'png'],
  gif: [],
  bmp: [],
}

const bufferOf = (bytes: Uint8Array) => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer

async function decode(bytes: Uint8Array, type: SourceType): Promise<ImageData> {
  switch (type) {
    case 'jpeg':
      // "Preserve" means the EXIF orientation is applied to the pixels.
      return (await import('@jsquash/jpeg/decode.js')).default(bufferOf(bytes), { preserveOrientation: true })
    case 'png':
      return (await import('@jsquash/png/decode.js')).default(bufferOf(bytes))
    case 'gif':
    case 'bmp':
      throw new Error(`${type.toUpperCase()} files can't be read here yet`)
    default:
      return (await decodePixels(new Blob([bufferOf(bytes)]))).imageData
  }
}

/** The decoder fills what is missing of a JPEG with grey and says nothing. */
function isWhole(jpeg: Uint8Array): boolean {
  let at = 2
  // The marker inside a thumbnail doesn't count: those sit before the scan data.
  while (at + 4 <= jpeg.length && jpeg[at] === 0xff && jpeg[at + 1] !== 0xda) at += 2 + ((jpeg[at + 2] << 8) | jpeg[at + 3])
  for (let end = jpeg.length - 2; end > at; end--) if (jpeg[end] === 0xff && jpeg[end + 1] === 0xd9) return true
  return false
}

/** A sound image, but of a kind this tool leaves alone. */
export class Unsupported extends Error {}

async function readSource(bytes: Uint8Array): Promise<{ image: ImageData; type: SourceType; credits: Credits | null }> {
  const type = sniff(bytes)
  if (!type) throw new Error('not an image this tool can read')
  if (isAnimated(bytes, type)) throw new Unsupported('animations are not supported')
  if (type === 'jpeg' && !isWhole(bytes)) throw new Error('the file is cut off')
  const { icc, wide, ...turn } = readMetadata(bytes, type)
  if (wide) throw new Unsupported('HDR and wide colours without a profile are not supported')
  const image = orient(await decode(bytes, type), turn)
  if (icc) convertToSrgb(image, icc)
  return { image, type, credits: readCredits(bytes, type) }
}

async function resized(image: ImageData, resize: Resize): Promise<ImageData> {
  const size = outputSize(image.width, image.height, resize)
  if (size.width === image.width && size.height === image.height) return image
  const { default: scale } = await import('@jsquash/resize')
  return scale(image, { ...size, method: 'lanczos3', linearRGB: true, premultiply: true })
}

async function encodeAll(image: ImageData, hasAlpha: boolean, formats: readonly FormatId[], goal: Goal, credits: Credits | null): Promise<Output[]> {
  await initLook()
  const pixels = sampleOf(image, detailRect(image))
  const full = new Judge(image, hasAlpha)
  const sample = pixels && new Judge(pixels, hasAlpha)
  const { width, height } = image
  try {
    const outputs: Output[] = []
    for (const format of formats) {
      const range = getFormat(format).quality
      const measure = async (judge: Judge, quality: number): Promise<Attempt & { data: Uint8Array }> => {
        const data = new Uint8Array(await (await encodePixels(judge.image, format, quality, hasAlpha, judge === full ? credits : null)).arrayBuffer())
        // Lossless: nothing to compare.
        const score = range ? judge.score(await decode(data, sniff(data)!), format) : 100
        return { quality, bytes: data.length, score, data }
      }
      const onFull = (quality: number) => measure(full, quality)
      const found = !range
        ? { ...(await onFull(100)), met: true }
        : sample
          ? await solveSampled(
              goal,
              range,
              { evaluate: (quality) => measure(sample, quality), memo: new Map() },
              { evaluate: onFull, memo: new Map() },
              (width * height) / (sample.image.width * sample.image.height),
            )
          : await solve(goal, range, onFull)
      const met = goal.kind === 'fit' ? found.bytes <= goal.maxBytes : found.met
      outputs.push({ format, resizedTo: null, width, height, bytes: found.data, quality: range && found.quality, score: found.score, met })
    }
    return outputs
  } finally {
    full.free()
    sample?.free()
  }
}

/** The app's rule: the smallest file that reaches the look; within a byte limit where none does, the best-looking one; else the closest. */
function best(outputs: Output[], goal: Goal): Output | undefined {
  const bySize = (a: Output, b: Output) => a.bytes.length - b.bytes.length
  const byScore = (a: Output, b: Output) => b.score - a.score || bySize(a, b)
  const met = outputs.filter((o) => o.met)
  const clean = goal.kind === 'fit' ? met.filter((o) => o.score >= getLook(LIMIT_LOOK).score) : met
  if (clean.length > 0) return clean.sort(bySize)[0]
  if (met.length > 0) return met.sort(byScore)[0]
  return outputs.sort(goal.kind === 'fit' ? bySize : byScore)[0]
}

export async function compress({ file, formats, goal, resize, widths }: Job): Promise<Compressed> {
  const source = await readFile(file)
  const { image, type, credits } = await readSource(source)
  const hasAlpha = hasAnyAlpha(image)
  const main = await resized(image, resize)
  const isResized = main !== image

  const kept: Output = { format: null, resizedTo: null, width: image.width, height: image.height, bytes: source, quality: null, score: 100, met: true }

  const listed = Array.isArray(formats)
  // Our own result: a second round would only pile new loss on the old.
  const finished = !listed && !isResized && goal.kind === 'look' && isMarked(source)
  const automatic = AUTO.filter((f) => !hasAlpha || getFormat(f).supportsAlpha)
  const candidates = listed ? formats : formats === 'same' ? SAME[type] : formatsFor(automatic, { sourceType: type, hasAlpha, width: main.width, height: main.height })
  let outputs = finished ? [kept] : await encodeAll(main, hasAlpha, candidates, goal, credits)
  if (!listed && !finished) {
    const pick = best(outputs, goal)
    const fits = goal.kind !== 'fit' || source.length <= goal.maxBytes
    const keepable = !isResized && canKeep(type, candidates)
    const keep = !pick || (keepable && ((fits && !pick.met) || pick.bytes.length >= source.length))
    outputs = [keep ? { ...kept, met: fits } : pick]
  }
  const chosen = outputs.map((o) => o.format ?? SAME[type][0])
  for (const resizedTo of widths.filter((w) => w < main.width)) {
    const smaller = await encodeAll(await resized(image, { width: resizedTo }), hasAlpha, chosen, goal, credits)
    outputs.push(...smaller.map((o) => ({ ...o, resizedTo })))
  }
  return { width: image.width, height: image.height, sourceBytes: source.length, outputs }
}
