import { getFormat, getLook, type LookId } from '../engine/formats'
import { formatBytes, savings } from '../engine/format-bytes'
import type { ImageEntry, Variant } from '../state/types'
import { formatName } from './format'
import type { Moment } from './thread'

/** '62% smaller', '4% larger', 'the same size'. */
export function smaller(original: number, bytes: number): string {
  const pct = savings(original, bytes) * 100
  if (Math.round(pct) === 0) return 'the same size'
  // Tiny leftovers of a huge file would all read "99%".
  return pct > 99 ? `${pct.toFixed(1)}% smaller` : `${Math.abs(Math.round(pct))}% ${pct > 0 ? 'smaller' : 'larger'}`
}

/** The score as the app prints it. Rounded down: 79.8 has not reached 80. */
export const shownScore = (score: number) => Math.max(0, Math.floor(score))

/** What a score below the looks means, on the metric's own scale: 70 high, 50 medium. */
const belowLooks = (score: number) => (score >= 50 ? 'People will notice.' : 'Plainly worse.')

interface OnStage {
  image: ImageEntry
  /** The file at the thread; null = the original. */
  file: Variant | null
  /** What the goal asks of the format in play. */
  goal: Variant | null
  look: LookId
  maxBytes: number | null
  moment: Moment
  showOriginal: boolean
  /** Extra files are still being made. */
  more: boolean
}

/** The one sentence under the photo: what you are looking at, or what your hand is doing. */
export function stageWords({ image, file, goal, look, maxBytes, moment, showOriginal, more }: OnStage): string {
  if (image.width === null) return `Reading ${image.name}…`
  if (showOriginal) return `The original, ${formatBytes(image.bytes)}. Let go to flip back.`
  const measuring = goal?.status === 'queued' || goal?.status === 'encoding'
  const limit = maxBytes === null ? '' : formatBytes(maxBytes)
  const name = maxBytes === null ? getLook(look).label : `your ${limit} limit`
  if (moment.taut) {
    if (measuring) return 'Still measuring. The catch comes in a moment.'
    const passable = goal !== null && goal.spec.goal.kind !== 'lossless'
    return !passable ? 'This format has one size only.' : more ? 'It catches here. Smaller files are on their way.' : `It catches here. Pull harder to go past ${name}.`
  }
  if (moment.tries > 0) return `It catches here. Press down ${moment.tries === 1 ? 'twice' : 'once'} more to go past ${name}.`
  if (moment.pulling && !moment.past) return file ? 'Above the thread: the finished file. Below: the original.' : 'Pull down. Above the thread the finished file appears.'
  if (!file) {
    if (image.pinned === 'original') return 'You kept the original. Pull it down for a smaller file.'
    return measuring || !goal ? 'Looking for the smallest file that still looks the same…' : 'Nothing smaller looks the same, so the original stays.'
  }
  const format = formatName(file.spec.format)
  const { score } = file
  if (moment.past) {
    if (maxBytes !== null) return `Smaller than ${name} asks for.`
    return `Past ${name}. ${score! >= getLook('glance').score ? `${getLook('glance').means}.` : belowLooks(score!)}`
  }
  if (image.hasAlpha && !getFormat(file.spec.format).supportsAlpha) return `${format} can’t keep the transparency.`
  if (file.spec.goal.kind === 'lossless') return 'Pixel for pixel the same.'
  if (file.key === goal?.key) {
    if (!file.met) return maxBytes === null ? `No ${format} file reaches ${name}. This is the closest.` : `${format} can’t get under ${limit}. This is the smallest.`
    return maxBytes === null ? `${name}. ${getLook(look).means}.` : `The best look that fits ${name}.`
  }
  // A ready file of a stricter look was chosen on purpose: say what it is.
  const { goal: made } = file.spec
  if (made.kind === 'look' && file.met) return `${getLook(made.look).label}. ${getLook(made.look).means}.`
  return maxBytes === null ? 'Larger than it has to be. Pull down until it catches.' : `Over ${name}. Pull down until it catches.`
}

/** The start page talks about the pull while you do it; before that it says what to do. */
export function startWords(moment: Moment, file: { bytes: number; score: number } | null, original: number, touched: boolean): string[] | null {
  if (moment.past && file) {
    if (file.score >= 70) return ['A little too far.', 'Side by side, it can show.']
    return ['Now it shows.', moment.pulling ? 'Look in the ring.' : 'Pull it back up.']
  }
  if (moment.taut) return ['It caught.', 'Pull harder and the loss shows.']
  if (moment.pulling) return ['Above the thread: the small file.', 'Below: the original.']
  if (!touched || !file) return null
  return file.score < 85 ? [`${smaller(original, file.bytes)},`, 'and it looks the same.'] : [`${smaller(original, file.bytes)} so far.`, 'Keep pulling until it catches.']
}
