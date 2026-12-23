import { finalPaths } from '../engine/export'
import { getFormat, outputPath, renamed, type FormatId, type Resize, type VariantSpec } from '../engine/formats'
import { needsFallback, pictureMarkup } from '../engine/picture'
import type { SourceType } from '../engine/sniff'
import { currentPick, currentSpec, formatVariant } from './pick'
import type { SettingsState } from './settings'
import { ORIGINAL, type ImageEntry } from './types'

export type ExportSettings = Pick<SettingsState, 'enabled' | 'look' | 'maxBytes' | 'maxEdge' | 'widths' | 'names' | 'exportContent'>

export interface PlannedFile {
  imageId: string
  /** Where the export writes it: safe and unique across the whole export. */
  path: string
  mime: string
  width: number
  lastModified: Date
  /** null: not encoded yet, and `encode` says how. */
  blob: Blob | null
  encode: { spec: VariantSpec; resize: Resize } | null
}

export interface ExportPlan {
  files: PlannedFile[]
  /** Images still waiting on their result, and images that have none. */
  pending: number
  failed: number
}

/** What smaller widths of an original are written in: its own format where that can be encoded. */
const ENCODABLE: Record<SourceType, FormatId> = {
  jpeg: 'jpeg',
  webp: 'webp',
  avif: 'avif',
  jxl: 'jxl',
  heic: 'jpeg',
  png: 'png',
  gif: 'png',
  bmp: 'png',
}

/**
 * What an export writes. Every image's pick (or its result in the chosen format); with export widths, also the
 * same format and goal at each smaller width, and a JPEG (PNG with transparency) for browsers that lack the format.
 * `only` narrows it to some of the images; numbers in names still count all of them, so a file is called the same
 * however it leaves.
 */
export function planExport(images: readonly ImageEntry[], settings: ExportSettings, only?: readonly string[]): ExportPlan {
  const { exportContent, widths, maxEdge, names } = settings
  const resize = maxEdge === null ? null : { maxEdge }
  const files: PlannedFile[] = []
  let pending = 0
  let failed = 0
  for (const [i, image] of images.entries()) {
    if (only && !only.includes(image.id)) continue
    if (image.status === 'error') {
      failed++
      continue
    }
    const key = exportContent === 'picks' ? currentPick(image, settings) : (formatVariant(image, exportContent, settings)?.key ?? null)
    const variant = key === null || key === ORIGINAL ? null : image.variants[key]
    const { id: imageId, width } = image
    const relativePath = renamed(image.relativePath, names, i + 1, images.length)
    if (width === null || (key !== ORIGINAL && variant?.status !== 'done')) {
      const waiting = Object.values(image.variants).some((v) => v.status === 'queued' || v.status === 'encoding')
      if (variant?.status === 'error' || !waiting) failed++
      else pending++
      continue
    }
    const lastModified = new Date(image.file.lastModified)
    const own: PlannedFile[] = []
    const add = (spec: VariantSpec, size: { width: number; suffix?: string }, blob: Blob | null, resize: Resize) =>
      own.push({
        imageId,
        path: outputPath(relativePath, spec, size),
        mime: getFormat(spec.format).mime,
        width: size.width,
        lastModified,
        blob,
        encode: blob ? null : { spec, resize },
      })

    if (variant) add(variant.spec, { width }, variant.blob, resize)
    else own.push({ imageId, path: relativePath, mime: `image/${image.sourceType}`, width, lastModified, blob: image.file, encode: null })

    if (widths.length > 0) {
      const spec = variant?.spec ?? currentSpec(ENCODABLE[image.sourceType], settings)
      // The image's own width is the file above.
      for (const w of widths) if (w < width) add(spec, { width: w, suffix: `-${w}` }, null, { width: w })
      if (own.every((f) => needsFallback(f.mime))) {
        const format = image.hasAlpha ? 'png-lossy' : 'jpeg'
        const existing = formatVariant(image, format, settings)
        add(existing?.spec ?? currentSpec(format, settings), { width }, existing?.blob ?? null, resize)
      }
    }
    files.push(...own)
  }
  return { files: finalPaths(files), pending, failed }
}

/** Markup for one image, naming only files of the plan. '' while the image has none. */
export function snippetFor(image: ImageEntry, files: readonly PlannedFile[]): string {
  return pictureMarkup(files.filter((f) => f.imageId === image.id), { width: image.width ?? 0, height: image.height ?? 0 })
}
