import { finalPaths } from '../engine/export'
import { formatsFor, getFormat, outputPath, renamed, type FormatId, type Resize, type VariantSpec } from '../engine/formats'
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
  /** Images still waiting on their result. */
  pending: number
  /** Names of the images that have none. */
  failed: string[]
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
 * What each image is called in an export, and the path its results are named after: the same without its type, unless
 * photo.jpg lies next to photo.png. Those become photo.jpg.avif and photo.png.avif.
 */
export function namedSources(images: readonly ImageEntry[], names: string): { name: string; base: string }[] {
  const stem = (image: ImageEntry) => image.relativePath.replace(/\.[^./]*$/, '').toLowerCase()
  const types = new Map<string, Set<string>>()
  for (const image of images) types.set(stem(image), (types.get(stem(image)) ?? new Set()).add(image.relativePath))
  return images.map((image, i) => {
    const name = renamed(image.relativePath, names, i + 1, images.length)
    // Numbered names tell them apart already.
    return { name, base: types.get(stem(image))!.size > 1 && !names.includes('{n}') ? `${name}.x` : name }
  })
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
  const failed: string[] = []
  const named = namedSources(images, names)
  for (const [i, image] of images.entries()) {
    if (only && !only.includes(image.id)) continue
    if (image.status === 'error') {
      failed.push(image.name)
      continue
    }
    const key = exportContent === 'picks' ? currentPick(image, settings) : (formatVariant(image, exportContent, settings)?.key ?? null)
    const variant = key === null || key === ORIGINAL ? null : image.variants[key]
    const { id: imageId, width } = image
    const { name, base } = named[i]
    // Asked for by name, though it is not among the formats made by themselves.
    const extra = exportContent !== 'picks' && !variant && !formatsFor(settings.enabled, image).includes(exportContent) ? currentSpec(exportContent, settings) : null
    if (width === null || (key !== ORIGINAL && !extra && variant?.status !== 'done')) {
      const waiting = Object.values(image.variants).some((v) => v.status === 'queued' || v.status === 'encoding')
      if (variant?.status === 'error' || !waiting) failed.push(image.name)
      else pending++
      continue
    }
    const lastModified = new Date(image.file.lastModified)
    const own: PlannedFile[] = []
    const add = (spec: VariantSpec, size: { width: number; suffix?: string }, blob: Blob | null, resize: Resize) =>
      own.push({
        imageId,
        path: outputPath(base, spec, size),
        mime: getFormat(spec.format).mime,
        width: size.width,
        lastModified,
        blob,
        encode: blob ? null : { spec, resize },
      })

    const made = variant?.spec ?? extra
    if (made) add(made, { width }, variant?.blob ?? null, resize)
    else own.push({ imageId, path: name, mime: `image/${image.sourceType}`, width, lastModified, blob: image.file, encode: null })

    if (widths.length > 0) {
      const spec = made ?? currentSpec(ENCODABLE[image.sourceType], settings)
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
