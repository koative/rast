import { getLook, type Goal, type LookId } from './formats'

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
  /** How far past the target solveSampled() lets a met result land rather than spend another full encode. */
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

/**
 * Measures until two neighbouring qualities sit on either side of the target, or the range ends first. With
 * `within`, also stops at an attempt that meets the goal by less than that.
 */
async function bracket(curve: Curve, range: Range, at: Evaluate<Attempt>, memo: Map<number, Attempt>, within = 0): Promise<void> {
  const { value, target } = curve
  let streak = 0
  let lastSide = 0
  for (let tries = 0; ; tries++) {
    const [above, below] = neighbours(curve, memo)
    const low = below ? below.quality : range.min - 1
    const high = above ? above.quality : range.max + 1
    const met = curve.wants === 'above' ? above : below
    if (high - low <= 1 || (met && Math.abs(value(met) - target) < within)) return

    let guess: number
    if (above && below) {
      const share = (target - value(below)) / (value(above) - value(below))
      guess = low + share * (high - low)
      // A bent curve keeps landing on one side: step further from that end each time, up to a bisection.
      if (streak > 1) {
        const reach = (from: number) => Math.min((high - low) / 2, Math.max(1, Math.abs(from - guess)) * 2 ** (streak - 1))
        guess = lastSide > 0 ? high - reach(high) : low + reach(low)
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
    const quality = Math.min(high - 1, Math.max(low + 1, Math.round(guess)))
    const side = value(await at(quality)) >= target ? 1 : -1
    streak = side === lastSide ? streak + 1 : 1
    lastSide = side
  }
}

/**
 * Smallest integer quality that reaches a look, or the best-scoring one within a byte limit. Where the score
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
  const curve = curveOf(goal, range)
  await bracket(curve, range, at, memo)
  return answer(curve, memo)
}

/** One set of pixels to try qualities on, with everything measured on it so far. */
export interface Trials<A extends Attempt> {
  evaluate: Evaluate<A>
  memo: Map<number, A>
}

/** Full-size encodes one goal may spend on landing within the slack; from then on it settles for less. */
const FULL_TRIES = 3

/**
 * solve() for images too big to search on: search on a small sample, encode the full image at the quality found
 * there, and correct by how far the full result lands from the sample's. The answer is always a full attempt, and
 * a met look is never below its score. It is near the smallest file, not exactly it: a result less than a point
 * above the score (or 5% under a byte limit) is taken without trying the next lower qualities, and after
 * FULL_TRIES full encodes one further off is. Replayed on the measured curves of four images, that made files 1%
 * larger than the smallest on average, 12% at worst.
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
  const curve = curveOf(goal, range)
  const up = curve.wants === 'above'
  const onSample = remember(sample.evaluate, sample.memo)
  const onFull = remember(full.evaluate, full.memo)
  // Aim for the middle of the slack: a sample result just past the target would often miss it on the full image.
  const aim = curve.target + ((up ? 1 : -1) * curve.slack) / 4

  for (let tries = 0; ; tries++) {
    const [above, below] = neighbours(curve, full.memo)
    const low = below ? below.quality : range.min - 1
    const high = above ? above.quality : range.max + 1
    const met = up ? above : below
    const stride = 2 ** Math.max(0, tries - FULL_TRIES + 1)
    if (high - low <= 1 || (met && Math.abs(curve.value(met) - curve.target) < curve.slack * stride)) break

    // Full attempts tell how the sample differs from the whole image; the one closer to the target counts for more.
    let shift = up ? 0 : Math.log(pixelRatio)
    const near = [above, below].filter((a) => a !== undefined)
    if (near.length > 0) {
      const weights = near.map((a) => 1 / (Math.abs(curve.value(a) - curve.target) + 0.001))
      const shifts = await Promise.all(near.map(async (a) => curve.value(a) - curve.value(await onSample(a.quality))))
      shift = shifts.reduce((sum, s, i) => sum + s * weights[i], 0) / weights.reduce((a, b) => a + b)
    }
    const shifted = { ...curve, target: aim - shift }
    await bracket(shifted, range, onSample, sample.memo, curve.slack / 2)
    const found = answer(shifted, sample.memo)
    // Out of reach on the sample: only the end of the range can still meet the goal.
    let quality = found.met ? found.quality : up ? range.max : range.min
    // The sample keeps misleading: take ever larger steps from the last miss instead.
    if (stride > 1) quality = up ? Math.max(quality, low + stride) : Math.min(quality, high - stride)
    await onFull(Math.min(high - 1, Math.max(low + 1, quality)))
  }
  return answer(curve, full.memo)
}
