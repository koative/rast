import type { Credits } from '../credits'
import { getFormat, type FormatId, type Goal, type Resize } from '../formats'
import { initLook } from '../look'
import { solve, solveSampled, type Attempt } from '../solve'
import { decodePixels, decodeSource, toPngBlob, toThumbBlob, type Decoded } from './decode'
import { encodePixels } from './encode'
import { Judge } from './judge'
import type { DiffResult, EncodeResult, ProbeResult, WorkerRequest, WorkerResponse, WorkerResult } from './protocol'
import { sampleOf } from './sample'

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null
  postMessage(message: WorkerResponse): void
}

/** A measured full-size encode, with what its result needs if it is the one chosen. */
interface FileAttempt extends Attempt {
  blob: Blob
  ms: number
  native: boolean
}

/** The one decoded image this worker keeps, with its scorers and every attempt measured on it per format. */
interface Held extends Decoded {
  imageId: string
  resize: string
  full: Judge
  /** Small stand-in that large images are searched on. */
  sample: Judge | null
  attempts: Map<FormatId, { full: Map<number, FileAttempt>; sample: Map<number, Attempt> }>
}

let held: Held | null = null

/** The pool routes jobs for the same image and size here when it can. */
async function hold(imageId: string, source: Blob, resize: Resize): Promise<Held> {
  const size = JSON.stringify(resize)
  if (held?.imageId === imageId && held.resize === size) return held
  // Release the previous image before allocating the next one.
  held?.full.free()
  held?.sample?.free()
  held = null
  const decoded = await decodeSource(source, resize)
  const sample = sampleOf(decoded.imageData, decoded.patch)
  held = {
    ...decoded,
    imageId,
    resize: size,
    full: new Judge(decoded.imageData, decoded.hasAlpha),
    sample: sample && new Judge(sample, decoded.hasAlpha),
    attempts: new Map(),
  }
  return held
}

async function probe({ imageData, hasAlpha, native, patch, sourceWidth, sourceHeight }: Held): Promise<ProbeResult> {
  const [displayBlob, thumbBlob] = await Promise.all([
    native && imageData.width === sourceWidth ? null : toPngBlob(imageData),
    toThumbBlob(imageData, hasAlpha),
  ])
  return {
    width: imageData.width,
    height: imageData.height,
    sourceWidth,
    sourceHeight,
    hasAlpha,
    displayBlob,
    thumbBlob,
    patch,
  }
}

let cancelledId = 0

async function measure(judge: Judge, format: FormatId, quality: number, jobId: number, credits: Credits | null = null) {
  if (jobId === cancelledId) throw new DOMException('The operation was aborted.', 'AbortError')
  const start = performance.now()
  const blob = await encodePixels(judge.image, format, quality, judge.hasAlpha, credits)
  const ms = performance.now() - start
  const { imageData: output, native } = await decodePixels(blob)
  return { quality, bytes: blob.size, score: judge.score(output, format), blob, ms, output, native }
}

async function encodeLossless({ imageData, hasAlpha, credits }: Held, format: FormatId): Promise<EncodeResult> {
  const start = performance.now()
  const blob = await encodePixels(imageData, format, 100, hasAlpha, credits)
  return {
    blob,
    bytes: blob.size,
    width: imageData.width,
    height: imageData.height,
    quality: null,
    score: 100,
    met: true,
    ms: performance.now() - start,
    previewBlob: null,
  }
}

async function encode(image: Held, format: FormatId, goal: Goal, jobId: number): Promise<EncodeResult> {
  const range = getFormat(format).quality
  if (range === null) return encodeLossless(image, format)
  await initLook()
  const { full, sample } = image
  let known = image.attempts.get(format)
  if (!known) image.attempts.set(format, (known = { full: new Map(), sample: new Map() }))

  const onFull = async (quality: number): Promise<FileAttempt> => {
    const { output: _output, ...attempt } = await measure(full, format, quality, jobId, image.credits)
    return attempt
  }
  const onSample = async (quality: number): Promise<Attempt> => {
    const { bytes, score } = await measure(sample!, format, quality, jobId)
    return { quality, bytes, score }
  }
  const { width, height } = full.image
  const found = sample
    ? await solveSampled(
        goal,
        range,
        { evaluate: onSample, memo: known.sample },
        { evaluate: onFull, memo: known.full },
        (width * height) / (sample.image.width * sample.image.height),
      )
    : await solve(goal, range, onFull, known.full)

  const { blob, bytes, quality, score, met, ms } = found
  return {
    blob,
    bytes,
    width,
    height,
    quality,
    score,
    met,
    ms,
    previewBlob: found.native ? null : await toPngBlob((await decodePixels(blob)).imageData),
  }
}

/** Yellow where a difference starts to show, red where it is clear, more opaque the stronger it is. */
async function diff({ full }: Held, encoded: Blob): Promise<DiffResult> {
  await initLook()
  const { imageData: output } = await decodePixels(encoded)
  const { data, width, height } = full.diffMap(output, encoded.type === 'image/jpeg' ? 'jpeg' : 'png')
  const heat = new ImageData(width, height)
  for (let i = 0; i < data.length; i++) heat.data.set([255, 200 * (1 - data[i] / 255), 0, data[i]], i * 4)
  return { width, height, blob: await toPngBlob(heat) }
}

async function handle(req: Exclude<WorkerRequest, { kind: 'cancel' }>): Promise<WorkerResult> {
  const image = await hold(req.imageId, req.source, req.resize)
  if (req.kind === 'probe') return probe(image)
  if (req.kind === 'diff') return diff(image, req.encoded)
  return encode(image, req.spec.format, req.spec.goal, req.id)
}

/** What went wrong in words that say what to do. Running out of memory has many names, depending on who asked for it. */
function explain(error: Error): string {
  const memory = ['RuntimeError', 'RangeError'].includes(error.name) || /memory|allocat|aborted\(|canvas|2D context/i.test(error.message)
  if (memory) return 'It has too many pixels for the memory of this browser. A longest side of 8000 px or less may work.'
  // The browsers' own words for a damaged file ("The source image could not be decoded") are all alike.
  if (['InvalidStateError', 'EncodingError'].includes(error.name)) return 'The file is damaged or incomplete.'
  // After a deploy the server no longer has the files of the version this tab runs.
  if (/imported module|module script|wasm.*(404|HTTP|status)|Failed to fetch/i.test(error.message)) return 'This page is older than the app. Reload it: your images come back.'
  return error.message
}

scope.onmessage = ({ data: req }) => {
  if (req.kind === 'cancel') {
    cancelledId = req.id
    return
  }
  handle(req).then(
    (result) => scope.postMessage({ id: req.id, ok: true, result }),
    (err: unknown) => {
      const error =
        err instanceof Error ? { name: err.name, message: explain(err) } : { name: 'Error', message: String(err) }
      scope.postMessage({ id: req.id, ok: false, error })
    },
  )
}
