export interface Scorer {
  /** SSIMULACRA2 vs. the reference given at creation; RGBA 8-bit sRGB, alpha ignored. 100 = identical. */
  score(rgba: Uint8ClampedArray): number
  /** Where the difference is: one byte per cell, row-major, 0 = same … 255 = clearly visible. */
  diffMap(rgba: Uint8ClampedArray): { data: Uint8Array; width: number; height: number }
  free(): void
}
