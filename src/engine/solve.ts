import { getLook, LIMIT_LOOK, type Goal, type LookId } from './formats'

export interface Attempt {
  quality: number
  bytes: number
  score: number
}

interface Range {
  min: number
  max: number
  /** Where a format usually reaches each look: tried first. */
  start?: Record<LookId, number>
}

type Evaluate<A> = (quality: number) => Promise<A>

/**
 * A goal as one rising curve over quality: the answer sits where `value` crosses `target`. A look wants the
 * lowest quality at or above it, a byte limit the highest quality below it.
 */
interface Curve {
  value: (attempt: Attempt) => number
  target: number
  wants: 'above' | 'below'
  /** First quality to try, and how much `value` rises per quality step until two attempts say better. */
  start: number
  slope: number
  /** How far past the target solveSampled() aims, so that the full image does not just miss it. */
  slack: number
}

function curveOf(goal: Extract<Goal, { kind: 'look' | 'fit' }>, range: Range): Curve {
  if (goal.kind === 'look') {
    const target = getLook(goal.look).score
    return { value: (a) => a.score, target, wants: 'above', start: range.start?.[goal.look] ?? target, slope: 0.5, slack: 1 }
  }
  // File size grows roughly exponentially with quality. Half a byte keeps an exact fit below the target.
  const target = Math.log(goal.maxBytes + 0.5)
  return { value: (a) => Math.log(a.bytes), target, wants: 'below', start: 75, slope: 0.04, slack: 0.05 }
}

const isMet = (curve: Curve, a: Attempt) => curve.value(a) >= curve.target === (curve.wants === 'above')

/** The measured attempt that answers the goal; when none meets it, the one that comes closest. */
function answer<A extends Attempt>(curve: Curve, memo: Map<number, A>): A & { met: boolean } {
  const all = [...memo.values()]
  const met = all.filter((a) => isMet(curve, a))
  const bestScore = (a: A, b: A) => b.score - a.score || a.bytes - b.bytes
  const [best] =
    curve.wants === 'above'
      ? met.length > 0
        ? met.sort((a, b) => a.quality - b.quality)
        : all.sort(bestScore)
      : met.length > 0
        ? met.sort(bestScore)
        : all.sort((a, b) => a.bytes - b.bytes)
  return { ...best, met: met.length > 0 }
}

/** Evaluates each quality at most once per memo. */
function remember<A>(evaluate: Evaluate<A>, memo: Map<number, A>): Evaluate<A> {
  return async (quality) => {
    const known = memo.get(quality)
    if (known) return known
    const attempt = await evaluate(quality)
    memo.set(quality, attempt)
    return attempt
  }
}

/** The lowest attempt above the target and the highest below that one: a wobble elsewhere cannot unsettle them. */
function neighbours<A extends Attempt>({ value, target }: Curve, memo: Map<number, A>): [above?: A, below?: A] {
  const rising = [...memo.values()].sort((a, b) => a.quality - b.quality)
  const at = rising.findIndex((a) => value(a) >= target)
  return at === -1 ? [undefined, rising.at(-1)] : [rising[at], rising[at - 1]]
}

function nearest(memo: Map<number, Attempt>, to: Attempt): Attempt | undefined {
  const distance = (a: Attempt) => Math.abs(a.quality - to.quality)
  return [...memo.values()].filter((a) => a !== to).sort((a, b) => distance(a) - distance(b))[0]
}

/** Attempts in a row that landed on the same side of the target. */
interface Streak {
  side: number
  length: number
}

/** The next quality to measure, or null when two neighbouring ones sit on either side of the target or the range ends first. */
function propose(curve: Curve, range: Range, memo: Map<number, Attempt>, tries: number, streak: Streak): number | null {
  const { value, target } = curve
  const [above, below] = neighbours(curve, memo)
  const low = below ? below.quality : range.min - 1
  const high = above ? above.quality : range.max + 1
  if (high - low <= 1) return null

  let guess: number
  if (above && below) {
    const share = (target - value(below)) / (value(above) - value(below))
    guess = low + share * (high - low)
    // A bent curve keeps landing on one side: step further from that end each time, up to a bisection.
    if (streak.length > 1) {
      const reach = (from: number) => Math.min((high - low) / 2, Math.max(1, Math.abs(from - guess)) * 2 ** (streak.length - 1))
      guess = streak.side > 0 ? high - reach(high) : low + reach(low)
    }
  } else {
    // Not crossed yet: follow the slope of the two nearest attempts (the default one until there are two).
    const near = above ?? below
    const next = near && nearest(memo, near)
    const slope = next ? (value(next) - value(near)) / (next.quality - near.quality) : curve.slope
    const step = near ? (target - value(near)) / slope : 0
    // A flat curve, or a fourth step without crossing: the end of the range settles whether the target is reachable.
    if (near && (tries > 3 || slope < curve.slope / 20)) guess = above ? range.min : range.max
    // Curves flatten towards the top: step a little further than the slope says, and further each time.
    else guess = near ? near.quality + Math.sign(step) * Math.max(Math.abs(step) * 1.25, 2 ** (tries - 1)) : curve.start
  }
  return Math.min(high - 1, Math.max(low + 1, Math.round(guess)))
}

/** Measures what propose() asks for until that is nothing, or until `enough` says so. */
async function bracket<A extends Attempt>(
  curve: Curve,
  range: Range,
  at: Evaluate<A>,
  memo: Map<number, A>,
  enough: (met: A | undefined, next: number, tries: number) => boolean | Promise<boolean> = () => false,
): Promise<void> {
  let streak: Streak = { side: 0, length: 0 }
  for (let tries = 0; ; tries++) {
    const quality = propose(curve, range, memo, tries, streak)
    if (quality === null) return
    const met = neighbours(curve, memo)[curve.wants === 'above' ? 0 : 1]
    if (await enough(met, quality, tries)) return
    const side = curve.value(await at(quality)) >= curve.target ? 1 : -1
    streak = { side, length: side === streak.side ? streak.length + 1 : 1 }
  }
}

/**
 * Smallest integer quality that reaches a look; with a byte limit the one for LIMIT_LOOK, or the best-scoring one that fits. Where the score
 * wobbles, it is a quality whose lower neighbour misses the look; an even lower one may reach it again. The returned
 * attempt was really measured and `met` describes it; out of reach, it is the closest attempt. Pass the same memo
 * for every goal of one image and format.
 */
export async function solve<A extends Attempt>(
  goal: Goal,
  range: Range,
  evaluate: Evaluate<A>,
  memo: Map<number, A> = new Map(),
): Promise<A & { met: boolean }> {
  const at = remember(evaluate, memo)
  if (goal.kind === 'quality') return { ...(await at(goal.quality)), met: true }
  if (goal.kind === 'lossless') return { ...(await at(range.max)), met: true }
  if (goal.kind === 'fit') {
    const wanted = await solve({ kind: 'look', look: LIMIT_LOOK }, range, evaluate, memo)
    if (wanted.met && wanted.bytes <= goal.maxBytes) return wanted
  }
  const curve = curveOf(goal, range)
  await bracket(curve, range, at, memo)
  return answer(curve, memo)
}

/** One set of pixels to try qualities on, with everything measured on it so far. */
export interface Trials<A extends Attempt> {
  evaluate: Evaluate<A>
  memo: Map<number, A>
}

/** Full-size encodes the sample may guide; if they all land on one side of the target it is no use for this image. */
const GUIDED = 2
/** Full-size encodes one goal may spend on more than reaching its target. */
const FULL_TRIES = 5
/** What another full encode has to promise: a file this much smaller, or this much closer to the byte limit. */
const WORTH = 0.05

/**
 * solve() for images too big to search on: search on a small sample, encode the full image at the quality found
 * there, and correct by how far the full result lands from the sample's. On smooth pictures the sample's curve is too
 * different to close in with, so after that the full attempts are followed instead. The answer is always one of them,
 * and a met look is never below its score. It is near the smallest file, not exactly it: the search ends when the next
 * quality to try would change the file by less than WORTH. That is counted in bytes, not in score, because near the
 * top of WebP's range half a point can be a third of the file.
 */
export async function solveSampled<A extends Attempt>(
  goal: Goal,
  range: Range,
  sample: Trials<Attempt>,
  full: Trials<A>,
  /** Pixels in the full image per sample pixel: the first estimate of its file size. */
  pixelRatio: number,
): Promise<A & { met: boolean }> {
  if (goal.kind === 'quality' || goal.kind === 'lossless') return solve(goal, range, full.evaluate, full.memo)
  if (goal.kind === 'fit') {
    const wanted = await solveSampled({ kind: 'look', look: LIMIT_LOOK }, range, sample, full, pixelRatio)
    if (wanted.met && wanted.bytes <= goal.maxBytes) return wanted
  }
  const curve = curveOf(goal, range)
  const up = curve.wants === 'above'
  const onSample = remember(sample.evaluate, sample.memo)
  const onFull = remember(full.evaluate, full.memo)
  // Aim a little past the target: a sample result just past it would often miss it on the full image.
  const aim = curve.target + ((up ? 1 : -1) * curve.slack) / 4

  /** The quality whose sample result, corrected by the nearest full attempt, answers the goal. */
  const guided = async (near: A | undefined): Promise<number> => {
    const shift = near ? curve.value(near) - curve.value(await onSample(near.quality)) : up ? 0 : Math.log(pixelRatio)
    const shifted = { ...curve, target: aim - shift }
    await bracket(shifted, range, onSample, sample.memo, (met) => met !== undefined && Math.abs(curve.value(met) - shifted.target) < curve.slack / 2)
    const found = answer(shifted, sample.memo)
    // Out of reach on the sample: only the end of the range can still meet the goal.
    return found.met ? found.quality : up ? range.max : range.min
  }
  /** Whether the file at `met` is as good as the one at the next quality, or enough has been spent. */
  const enough = async (met: A | undefined, next: number, tries: number) =>
    met !== undefined && (tries >= FULL_TRIES || Math.abs(Math.log((await onSample(next)).bytes / (await onSample(met.quality)).bytes)) < WORTH)

  let tries = 0
  for (; tries < GUIDED; tries++) {
    const [above, below] = neighbours(curve, full.memo)
    if (above && below) break
    const quality = await guided(above ?? below)
    if (full.memo.has(quality) || (await enough(up ? above : below, quality, tries))) break
    await onFull(quality)
  }
  await bracket(curve, range, onFull, full.memo, (met, next, more) => enough(met, next, tries + more))
  return answer(curve, full.memo)
}
