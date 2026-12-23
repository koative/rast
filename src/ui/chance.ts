/** The chance that a coin gets at least this many right. */
export function byChance(right: number, rounds: number): number {
  let ways = 1
  let total = 0
  for (let k = 0; k <= rounds; k++) {
    if (k >= right) total += ways
    ways = (ways * (rounds - k)) / (k + 1)
  }
  return total / 2 ** rounds
}
