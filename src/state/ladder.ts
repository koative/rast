import type { FormatId } from '../engine/formats'
import type { ImageEntry, Variant } from './types'

/** Results at qualities no goal asked for, made for the photo on screen: the thread passes them on its way down. */
export interface Ladder {
  imageId: string
  format: FormatId
  rungs: Variant[]
}

/** Shares of the lowest solved quality: a few steps past the point where the loss starts to show. */
const BELOW = [0.7, 0.45, 0.25]

/** The qualities worth having besides the ones already found, the most useful first; [] when nothing has a quality. */
export function rungQualities(solved: readonly Variant[]): number[] {
  const known = [...new Set(solved.flatMap((v) => v.quality ?? []))].sort((a, b) => b - a)
  const lowest = known.at(-1)
  if (lowest === undefined) return []
  // A byte limit leaves one result: there the way down from the original needs a step of its own.
  const above = known.length === 1 ? [Math.round((lowest + 100) / 2)] : []
  const between = known.slice(1).map((q, i) => Math.round((q + known[i]) / 2))
  return [...new Set([...BELOW.map((share) => Math.max(1, Math.round(lowest * share))), ...between, ...above])].filter((q) => !known.includes(q))
}

/** Every finished file of one format, largest first; what `ladder` adds counts only when it was made for this image. */
export function filesOf(image: ImageEntry, format: FormatId, ladder: Ladder | null = null): Variant[] {
  const rungs = ladder?.imageId === image.id && ladder.format === format ? ladder.rungs : []
  return [...Object.values(image.variants), ...rungs]
    .filter((v) => v.spec.format === format && v.status === 'done')
    .sort((a, b) => b.bytes! - a.bytes!)
}
