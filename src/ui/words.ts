import { getFormat, getLook, LIMIT_LOOK, type FormatId, type LookId } from '../engine/formats'
import { formatBytes, savings } from '../engine/format-bytes'
import type { ImageEntry, Variant } from '../state/types'
import { formatName, limitText } from './format'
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

/** What each look promises, in as few words as fit next to its name. */
export const SAME: Record<LookId, string> = { flicker: 'same when flipped', stare: 'same side by side', glance: 'same at a glance' }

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
  /** Formats still being tried: one of them may turn out smaller. */
  left?: readonly FormatId[]
  /** The map of the differences lies over the photo. */
  diff?: boolean
}

const list = new Intl.ListFormat('en')

/** The one sentence under the photo: what you are looking at, or what your hand is doing. */
export function stageWords({ image, file, goal, look, maxBytes, moment, showOriginal, more, left = [], diff = false }: OnStage): string {
  if (image.width === null) return `Reading ${image.name}…`
  if (showOriginal) return `The original, ${formatBytes(image.bytes)}. Let go to flip back.`
  const measuring = goal?.status === 'queued' || goal?.status === 'encoding'
  const limit = maxBytes === null ? '' : limitText(maxBytes)
  const name = maxBytes === null ? getLook(look).label : `your ${limit} limit`
  if (moment.taut) {
    if (measuring) return 'Still measuring. The catch comes in a moment.'
    const passable = goal !== null && goal.spec.goal.kind !== 'lossless'
    return !passable ? 'This format has one size only.' : more ? 'It catches here. Smaller files are on their way.' : `It catches here. ${moment.firm ? 'Let go and pull again' : 'Pull harder'} to go past ${name}.`
  }
  if (moment.tries > 0) return `It catches here. Press down ${moment.tries === 1 ? 'twice' : 'once'} more to go past ${name}.`
  if (moment.pulling && !moment.past) return file ? 'Above the thread: the finished file. Below: the original.' : 'Pull down. Above the thread the finished file appears.'
  if (!file) {
    if (image.pinned === 'original') return 'You kept the original. Pull it down for a smaller file.'
    if (measuring || !goal || left.length > 0) return 'Looking for the smallest file that still looks the same…'
    if (goal.status === 'error') return `No smaller file could be made of ${image.name}. ${goal.error}`
    return 'Nothing smaller looks the same, so the original stays.'
  }
  if (diff && !moment.pulling) return 'Where it differs, made much stronger than you would see it.'
  const format = formatName(file.spec.format)
  const { score } = file
  if (moment.past) {
    if (maxBytes !== null) return `Smaller than ${name} asks for.`
    return `Past ${name}. ${score! >= getLook('glance').score ? `${getLook('glance').means}.` : belowLooks(score!)}`
  }
  if (left.length > 0 && image.pinned === null) return `Best so far. ${list.format(left.map(formatName))} may still come out smaller.`
  if (image.hasAlpha && !getFormat(file.spec.format).supportsAlpha) return `${format} can’t keep the transparency.`
  if (file.spec.goal.kind === 'lossless') return 'Pixel for pixel the same.'
  if (file.key === goal?.key) {
    if (!file.met) return maxBytes === null ? `No ${format} file reaches ${name}. This is the closest.` : `${format} can’t get under ${limit}. This is the smallest.`
    if (maxBytes === null) return `${name}. ${getLook(look).means}.`
    const reached = ([LIMIT_LOOK, 'glance'] as const).find((id) => score! >= getLook(id).score)
    return reached ? `Fits ${name}. ${getLook(reached).means}.` : `Fits ${name}, but up close it shows. A shorter longest side would look better.`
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
  if (moment.taut) return ['It caught.', `${moment.firm ? 'Let go and pull again' : 'Pull harder'}, and the loss shows.`]
  if (moment.pulling) return ['Above the thread: the small file.', 'Below: the original.']
  if (!touched || !file) return null
  return file.score < 85 ? [`${smaller(original, file.bytes)},`, 'and it looks the same.'] : [`${smaller(original, file.bytes)} so far.`, 'Keep pulling until it catches.']
}

/** What a download came to, for the line that stays. */
export function finishedWords({ images, files, before, after, folder }: { images: number; files: number; before: number; after: number; folder: string | null }): string {
  const what = `${images} ${images === 1 ? 'image' : 'images'}${files > images ? `, ${files} files` : ''}`
  return `${folder === null ? `Downloaded ${what}` : `Saved ${what} in “${folder}”`}${after < before ? `, ${formatBytes(before - after)} lighter` : ''}.`
}
