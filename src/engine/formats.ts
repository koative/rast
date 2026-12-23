import type { SourceType } from './sniff.ts'

export type FormatId = 'jpeg' | 'webp' | 'avif' | 'png' | 'png-lossy' | 'jxl'
export type LookId = 'flicker' | 'stare' | 'glance'

export interface LookDef {
  id: LookId
  label: string
  /** SSIMULACRA2 score a result has to reach. */
  score: number
  means: string
}

/** Visual targets, strictest first. Meanings follow the official SSIMULACRA2 scale for 90 / 80 / 70. */
export const LOOKS: readonly LookDef[] = [
  { id: 'flicker', label: 'Flickerproof', score: 90, means: 'No visible change even when flipping between the two' },
  { id: 'stare', label: 'Stareproof', score: 80, means: 'No visible difference side by side at 100%' },
  { id: 'glance', label: 'Glanceproof', score: 70, means: 'Nothing looks wrong without the original next to it' },
]

/** A byte limit is a ceiling: below it nothing gets bigger than this look needs. */
export const LIMIT_LOOK: LookId = 'stare'

export type Goal =
  /** Smallest file that reaches the look's score. */
  | { kind: 'look'; look: LookId }
  /** The user's own encoder quality. */
  | { kind: 'quality'; quality: number }
  /** Like the look LIMIT_LOOK, but no larger than maxBytes: where that is too little room, the best-scoring file that fits. */
  | { kind: 'fit'; maxBytes: number }
  /** png only. */
  | { kind: 'lossless' }

export interface FormatDef {
  id: FormatId
  label: string
  mime: string
  ext: string
  defaultEnabled: boolean
  /** Slider and search range, and the quality where typical images reach each look; null = not tunable (png). */
  quality: { min: number; max: number; step: number; start: Record<LookId, number> } | null
  supportsAlpha: boolean
}

export interface VariantSpec {
  format: FormatId
  goal: Goal
}

const QUALITY_RANGE = { min: 1, max: 100, step: 1 } as const

/** png-lossy qualities are libimagequant max quality. */
export const FORMATS: readonly FormatDef[] = [
  {
    id: 'avif',
    label: 'AVIF',
    mime: 'image/avif',
    ext: 'avif',
    defaultEnabled: true,
    quality: { ...QUALITY_RANGE, start: { flicker: 92, stare: 65, glance: 49 } },
    supportsAlpha: true,
  },
  {
    id: 'webp',
    label: 'WebP',
    mime: 'image/webp',
    ext: 'webp',
    defaultEnabled: true,
    quality: { ...QUALITY_RANGE, start: { flicker: 100, stare: 86, glance: 62 } },
    supportsAlpha: true,
  },
  {
    id: 'jpeg',
    label: 'JPG',
    mime: 'image/jpeg',
    ext: 'jpg',
    defaultEnabled: true,
    quality: { ...QUALITY_RANGE, start: { flicker: 96, stare: 83, glance: 64 } },
    supportsAlpha: false,
  },
  {
    id: 'png-lossy',
    label: 'PNG-8',
    mime: 'image/png',
    ext: 'png',
    defaultEnabled: true,
    quality: { ...QUALITY_RANGE, start: { flicker: 100, stare: 90, glance: 62 } },
    supportsAlpha: true,
  },
  {
    id: 'png',
    label: 'PNG',
    mime: 'image/png',
    ext: 'png',
    defaultEnabled: true,
    quality: null,
    supportsAlpha: true,
  },
  {
    id: 'jxl',
    label: 'JPEG XL',
    mime: 'image/jxl',
    ext: 'jxl',
    defaultEnabled: false,
    quality: { ...QUALITY_RANGE, start: { flicker: 96, stare: 82, glance: 60 } },
    supportsAlpha: true,
  },
]

const BY_ID = Object.fromEntries(FORMATS.map((f) => [f.id, f])) as Record<FormatId, FormatDef>

export function getFormat(id: FormatId): FormatDef {
  const def = BY_ID[id]
  if (!def) throw new Error(`Unknown format: ${id}`)
  return def
}

export function getLook(id: LookId): LookDef {
  const def = LOOKS.find((l) => l.id === id)
  if (!def) throw new Error(`Unknown look: ${id}`)
  return def
}

/** Stable identifier of a variant: 'avif~stare', 'avif@55', 'avif<200000', 'png'. */
export function variantKey({ format, goal }: VariantSpec): string {
  switch (goal.kind) {
    case 'look':
      return `${format}~${goal.look}`
    case 'quality':
      return `${format}@${goal.quality}`
    case 'fit':
      return `${format}<${goal.maxBytes}`
    case 'lossless':
      return format
  }
}

/** Large photos share one or two workers: with AVIF first, half a minute would pass before anything showed. */
const QUICK_FIRST: readonly FormatId[] = ['jpeg', 'webp', 'avif', 'png-lossy', 'png', 'jxl']

/**
 * What every image gets, quick formats first: each enabled lossy format at the three looks, or once at the byte
 * limit when there is one; lossless png once.
 */
export function plannedSpecs(enabled: readonly FormatId[], maxBytes: number | null): VariantSpec[] {
  return QUICK_FIRST.filter((id) => enabled.includes(id)).flatMap((format): VariantSpec[] => {
    if (getFormat(format).quality === null) return [{ format, goal: { kind: 'lossless' } }]
    if (maxBytes !== null) return [{ format, goal: { kind: 'fit', maxBytes } }]
    return LOOKS.map(({ id: look }) => ({ format, goal: { kind: 'look', look } }))
  })
}

/** The longest side a WebP can have. */
export const MAX_WEBP = 16_383

/**
 * The enabled formats worth making of an image. PNG only makes a photo larger that a camera has already compressed,
 * and WebP ends at a size. When only those are enabled they are made all the same: then it is what was asked for.
 */
export function formatsFor(
  enabled: readonly FormatId[],
  { sourceType, hasAlpha, width, height }: { sourceType: SourceType; hasAlpha: boolean; width: number | null; height: number | null },
): readonly FormatId[] {
  const photo = !hasAlpha && (sourceType === 'jpeg' || sourceType === 'heic')
  const tall = Math.max(width ?? 0, height ?? 0) > MAX_WEBP
  const possible = enabled.filter((format) => !(tall && format === 'webp'))
  const worth = possible.filter((format) => !(photo && format.startsWith('png')))
  return [worth, possible, enabled].find((formats) => formats.length > 0) ?? []
}

/** Shown everywhere, mail apps included. */
const UNIVERSAL: readonly SourceType[] = ['jpeg', 'png', 'gif']

/** Whether an original may stand in for a result: only as a type that works anywhere, or one that was asked for. */
export function canKeep(type: SourceType, enabled: readonly FormatId[]): boolean {
  return UNIVERSAL.includes(type) || (enabled as readonly string[]).includes(type)
}

/** null keeps the size. maxEdge limits the longest edge. Neither ever enlarges. */
export type Resize = { maxEdge: number } | { width: number } | null

/** Pixel size of a width x height image after `resize`. */
export function outputSize(width: number, height: number, resize: Resize): { width: number; height: number } {
  if (!resize) return { width, height }
  const scale = 'width' in resize ? resize.width / width : resize.maxEdge / Math.max(width, height)
  if (scale >= 1) return { width, height }
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/** The pattern that keeps every file's name. */
export const KEEP_NAME = '{name}'

/** A path with its file named by a pattern: {name} is the old name, {n} the image's number. Folder and type stay. */
export function renamed(path: string, pattern: string, n: number, count: number): string {
  const slash = path.lastIndexOf('/') + 1
  const dot = path.lastIndexOf('.')
  const end = dot > slash ? dot : path.length
  const stem = path.slice(slash, end)
  const number = String(n).padStart(String(count).length, '0')
  // One pass, so that a file that is itself called "{n}" keeps its name.
  const name = pattern.replace(/\{(name|n)\}/g, (_, token) => (token === 'n' ? number : stem)).replace(/[/\\]/g, '-').trim()
  return path.slice(0, slash) + (name || stem) + path.slice(end)
}

/**
 * Output path for a variant, preserving the source folder tree.
 * 'shots/a/photo.JPG' + avif -> 'shots/a/photo.avif' (suffix '-1280': 'shots/a/photo-1280.avif').
 */
export function outputPath(sourceRelativePath: string, spec: VariantSpec, opts?: { suffix?: string }): string {
  const slash = sourceRelativePath.lastIndexOf('/')
  const dir = sourceRelativePath.slice(0, slash + 1)
  const name = sourceRelativePath.slice(slash + 1)
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  return `${dir}${stem}${opts?.suffix ?? ''}.${getFormat(spec.format).ext}`
}
