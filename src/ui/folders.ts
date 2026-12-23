import type { ImageEntry } from '../state/types'

/** Image ids grouped by their folder, both in the order they were added. */
export function byFolder(order: readonly string[], images: Record<string, ImageEntry>): Array<{ folder: string; ids: string[] }> {
  const groups = new Map<string, string[]>()
  for (const id of order) {
    const { folder } = images[id]
    const ids = groups.get(folder)
    if (ids) ids.push(id)
    else groups.set(folder, [id])
  }
  return [...groups].map(([folder, ids]) => ({ folder, ids }))
}
