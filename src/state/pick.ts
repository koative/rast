import { canKeep, FORMATS, formatsFor, getFormat, getLook, LIMIT_LOOK, LOOKS, variantKey, type FormatId, type VariantSpec } from '../engine/formats'
import type { SettingsState } from './settings'
import { ORIGINAL, type ImageEntry, type Variant } from './types'

export type PickSettings = Pick<SettingsState, 'enabled' | 'look' | 'maxBytes'>

const FORMAT_ORDER = Object.fromEntries(FORMATS.map((f, i) => [f.id, i])) as Record<FormatId, number>

/** What the settings ask of a format: the byte limit when there is one, else the current look; png is lossless. */
export function currentSpec(format: FormatId, { look, maxBytes }: Pick<PickSettings, 'look' | 'maxBytes'>): VariantSpec {
  if (getFormat(format).quality === null) return { format, goal: { kind: 'lossless' } }
  return { format, goal: maxBytes === null ? { kind: 'look', look } : { kind: 'fit', maxBytes } }
}

/** Key of the result that answers the settings in a format. */
export const goalKey = (format: FormatId, settings: Pick<PickSettings, 'look' | 'maxBytes'>) => variantKey(currentSpec(format, settings))

/**
 * Automatic pick among the enabled formats that keep the image's transparency: the smallest finished result that
 * reaches the current look (lossless PNG always does). With a byte limit that is LIMIT_LOOK, and where nothing within
 * the limit reaches it, the original if it fits, else the best-scoring result that does. The original also wins when it is no larger, nothing was resized and its type is one to hand out (see canKeep).
 * null while nothing has reached the goal and results are still coming. Once all are in and none did, the original
 * if it still qualifies, else the closest result.
 */
export function autoPick(image: ImageEntry, settings: PickSettings): string | null {
  const { enabled, maxBytes } = settings
  if (image.status === 'error') return null
  const keepable = image.width === image.sourceWidth && canKeep(image.sourceType, enabled)
  const safe = enabled.filter((format) => !image.hasAlpha || getFormat(format).supportsAlpha)
  // Only formats without transparency are on and the original won't do: then losing it is what was asked for.
  const candidates = (safe.length > 0 || keepable ? safe : enabled).flatMap((format) => image.variants[goalKey(format, settings)] ?? [])
  const smallest = (a: Variant, b: Variant) => a.bytes! - b.bytes! || FORMAT_ORDER[a.spec.format] - FORMAT_ORDER[b.spec.format]
  const best = (a: Variant, b: Variant) => b.score! - a.score! || smallest(a, b)
  const done = candidates.filter((v) => v.status === 'done')
  const met = done.filter((v) => v.met && (maxBytes === null || v.bytes! <= maxBytes))
  if (met.length > 0) {
    const clean = maxBytes === null ? met : met.filter((v) => v.score! >= getLook(LIMIT_LOOK).score)
    if (clean.length === 0) return keepable && image.bytes <= maxBytes! ? ORIGINAL : met.sort(best)[0].key
    const [pick] = clean.sort(smallest)
    return keepable && pick.bytes! >= image.bytes ? ORIGINAL : pick.key
  }
  if (candidates.some((v) => v.status === 'queued' || v.status === 'encoding')) return null
  if (keepable && (maxBytes === null || image.bytes <= maxBytes)) return ORIGINAL
  return done.sort(maxBytes === null ? best : smallest)[0]?.key ?? null
}

/** Whether a format is still being worked on for the goal of the settings: until then a smaller file may turn up. */
export const undecided = (image: ImageEntry, settings: PickSettings) =>
  image.status !== 'error' && formatsFor(settings.enabled, image).some((format) => ['queued', 'encoding'].includes(image.variants[goalKey(format, settings)]?.status ?? 'queued'))

/** Whether an image has no file of its own in a format: it would lose its transparency, gain nothing, or it failed. */
export const sitsOut = (image: ImageEntry, format: FormatId, settings: PickSettings) =>
  (image.hasAlpha && !getFormat(format).supportsAlpha) ||
  !formatsFor(settings.enabled, image).includes(format) ||
  image.variants[goalKey(format, settings)]?.status === 'error'

/** Why there is no result at all for the goal of the settings, once every format has tried; null when there is one. */
export function failure(image: ImageEntry, settings: PickSettings): string | null {
  const results = settings.enabled.flatMap((format) => image.variants[goalKey(format, settings)] ?? [])
  return results.length > 0 && results.every((v) => v.status === 'error') ? results[0].error : null
}

/** The result this image exports: the user's sign-off when it still exists, otherwise the automatic pick. */
export function currentPick(image: ImageEntry, settings: PickSettings): string | null {
  if (image.pinned === ORIGINAL) return ORIGINAL
  if (image.pinned !== null) {
    const v = image.variants[image.pinned]
    if (v && v.status !== 'error' && settings.enabled.includes(v.spec.format)) return image.pinned
  }
  return autoPick(image, settings)
}

/** The variant a format column or format export uses: its tuned result, else the one for the current goal. */
export function formatVariant(image: ImageEntry, format: FormatId, settings: PickSettings): Variant | null {
  return tunedVariant(image, format) ?? image.variants[goalKey(format, settings)] ?? null
}

/** The result at the user's own quality; a format has at most one. */
export function tunedVariant(image: ImageEntry, format: FormatId): Variant | undefined {
  return Object.values(image.variants).find((v) => v.spec.format === format && v.spec.goal.kind === 'quality')
}

/** Two goals can land on the very same file: small images often have one that passes every look. */
export const sameFile = (a: Variant, b: Variant) =>
  a.spec.format === b.spec.format && a.status === 'done' && b.status === 'done' && a.quality === b.quality && a.bytes === b.bytes

/** The files of a format to choose from: one per look, or the one for the byte limit; then the user's own quality. */
export function readyFiles(image: ImageEntry, format: FormatId, settings: PickSettings): Variant[] {
  const looks = settings.maxBytes === null && getFormat(format).quality !== null
  const keys = looks ? LOOKS.map(({ id: look }) => goalKey(format, { look, maxBytes: null })) : [goalKey(format, settings)]
  const files = [...keys.map((key) => image.variants[key]), tunedVariant(image, format)].filter((v) => v !== undefined)
  return files.filter((v, i) => !files.slice(0, i).some((earlier) => sameFile(earlier, v)))
}

/** Output bytes for a pick key ('original' → the source size); null while unresolved. */
export function pickBytes(image: ImageEntry, key: string | null): number | null {
  if (key === null) return null
  if (key === ORIGINAL) return image.bytes
  const v = image.variants[key]
  return v?.status === 'done' ? v.bytes : null
}
