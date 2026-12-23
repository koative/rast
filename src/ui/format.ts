import { getFormat, type FormatId } from '../engine/formats'
import type { ImageEntry } from '../state/types'

export const formatName = (format: FormatId) => getFormat(format).label

/** '1606 × 1062', and what became of it: '1606 × 1062 to 1600 × 1058'. */
export function dimensions({ width, height, sourceWidth, sourceHeight }: ImageEntry): string | null {
  if (width === null) return null
  const now = `${width} × ${height}`
  return sourceWidth === null || sourceWidth === width ? now : `${sourceWidth} × ${sourceHeight} to ${now}`
}

/** A size limit as it was asked for: '200 KB', of 1000 bytes each, so that every form counts it as under. */
export const limitText = (maxBytes: number) => `${Math.round(maxBytes / 1000)} KB`
