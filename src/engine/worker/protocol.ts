import type { Resize, VariantSpec } from '../formats'

/** Edge of the square 1:1 detail crop in output pixels (clamped to the image's smaller dimension). */
export const PATCH_SIZE = 192

/** Square region in output pixel coordinates (after resizing). */
export interface PatchRect {
  x: number
  y: number
  size: number
}

export interface ProbeResult {
  /** Output size: after `resize`. */
  width: number
  height: number
  sourceWidth: number
  sourceHeight: number
  hasAlpha: boolean
  /**
   * A PNG for <img> when the source itself won't do: the browser can't show it (HEIC on Chrome), or it was resized and
   * the browser's own scaling would look different from the reference the results are measured against.
   */
  displayBlob: Blob | null
  /** Always set: small preview, longest edge ≤ 512 px; JPEG, or PNG when the image has alpha. */
  thumbBlob: Blob
  /** The busiest detail, where compression shows first. */
  patch: PatchRect
}

export interface EncodeResult {
  blob: Blob
  bytes: number
  width: number
  height: number
  /** The encoder quality found or used; null for lossless png. */
  quality: number | null
  /** SSIMULACRA2 of this exact file against the reference pixels; 100 = identical. */
  score: number
  /** Whether this file reaches its goal. When false it is the closest attempt. */
  met: boolean
  /** Encode time of this file in the worker (excludes the search, source decode, scoring and previews). */
  ms: number
  /** Set when the browser cannot decode the output natively (jxl on most browsers): wasm-decoded PNG showing the true artifacts. */
  previewBlob: Blob | null
}

/** Heat map of where a result differs from the reference: transparent where same, hot where visible. Small; scale it up. */
export interface DiffResult {
  width: number
  height: number
  blob: Blob
}

interface PixelRequest {
  id: number
  imageId: string
  source: Blob
  resize: Resize
}

export type WorkerRequest =
  | (PixelRequest & { kind: 'probe' })
  | (PixelRequest & { kind: 'encode'; spec: VariantSpec })
  | (PixelRequest & { kind: 'diff'; encoded: Blob })
  /** Stops the running job `id` before its next encode; the job then answers with an AbortError. */
  | { id: number; kind: 'cancel' }

export type WorkerResult = ProbeResult | EncodeResult | DiffResult

export type WorkerResponse =
  | { id: number; ok: true; result: WorkerResult }
  | { id: number; ok: false; error: { name: string; message: string } }
