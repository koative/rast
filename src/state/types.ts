import type { FormatId, VariantSpec } from '../engine/formats'
import type { PatchRect } from '../engine/pool'
import type { SourceType } from '../engine/sniff'

export type VariantStatus = 'queued' | 'encoding' | 'done' | 'error'

/** One format solved for one goal. The user's own quality (goal.kind 'quality') is a tuned result. */
export interface Variant {
  key: string
  spec: VariantSpec
  status: VariantStatus
  /** Encoder quality found or used; null until done, and always for lossless png. */
  quality: number | null
  /** SSIMULACRA2 of the finished file against the original at its output size. */
  score: number | null
  /** The finished file reaches its goal; otherwise it is the closest attempt. */
  met: boolean
  bytes: number | null
  ms: number | null
  blob: Blob | null
  /** What an <img> shows: the encoded file, or a decoded PNG when the browser can't display the format. */
  viewUrl: string | null
  /** The decoded PNG behind viewUrl, kept to be saved with the result; null when the browser shows the file itself. */
  previewBlob: Blob | null
  error: string | null
}

export interface ImageEntry {
  id: string
  name: string
  relativePath: string
  /** Folder part of relativePath ('' for loose files). */
  folder: string
  file: File
  bytes: number
  sourceType: SourceType
  status: 'probing' | 'ready' | 'error'
  /** Output pixels, after resizing. */
  width: number | null
  height: number | null
  sourceWidth: number | null
  sourceHeight: number | null
  hasAlpha: boolean
  originalUrl: string | null
  thumbUrl: string | null
  /** The busiest detail, in output pixels. */
  patch: PatchRect | null
  error: string | null
  variants: Record<string, Variant>
  /** Variant key the user signed off; null means the automatic pick applies. */
  pinned: string | null
}

/** The original file is itself a valid pick when no result beats it. */
export const ORIGINAL = 'original'

export type ExportContent = 'picks' | FormatId
export type ExportDestination = 'zip' | 'folder'
export type View = 'stage' | 'grid'
