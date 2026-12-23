const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const

/** Human size with three digits, in thousands as file limits and most systems count: '812 B', '67.4 KB', '1.12 MB'. */
export function formatBytes(n: number): string {
  if (!Number.isFinite(n)) return '—'
  let value = Math.abs(n)
  let unit = 0
  // From 999.5 on it would round up to 1000 of the smaller unit.
  while (value >= 999.5 && unit < UNITS.length - 1) {
    value /= 1000
    unit++
  }
  const text = unit === 0 ? Math.round(value) : Number(value.toPrecision(Math.max(3, Math.ceil(Math.log10(value)))))
  return `${n < 0 && text !== 0 ? '-' : ''}${text} ${UNITS[unit]}`
}

/** Fraction saved: 0.93 = 93% smaller; negative when the output is bigger. 0 for an empty original. */
export function savings(original: number, output: number): number {
  if (!(original > 0)) return 0
  return 1 - output / original
}
