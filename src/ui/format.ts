import { getFormat, type FormatId } from '../engine/formats'
import type { ImageEntry } from '../state/types'

export function formatName(format: FormatId): string {
  if (format === 'png') return 'PNG'
  if (format === 'png-lossy') return 'PNG-8'
  return getFormat(format).label
}

export function dimensions(image: ImageEntry): string | null {
  return image.width === null || image.height === null ? null : `${image.width} × ${image.height}`
}
