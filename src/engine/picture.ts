export interface PictureFile {
  /** Relative to the page; encoded here. */
  path: string
  mime: string
  width: number
}

/** Types every browser shows in an <img>. */
const UNIVERSAL = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/bmp'])

export const needsFallback = (mime: string) => !UNIVERSAL.has(mime)

/** Percent-encoding leaves nothing that could end the attribute, or a srcset candidate (spaces and commas). */
const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/')

/**
 * <picture> markup for one image's files: a <source> per modern type, and an <img> on the universal one. When all
 * files are of modern types, the <img> takes the last of those types: the markup only names files it was given.
 */
export function pictureMarkup(files: readonly PictureFile[], size: { width: number; height: number }): string {
  const byMime = [...Map.groupBy(files, (f) => f.mime)].map(([mime, group]) => ({
    mime,
    files: group.toSorted((a, b) => a.width - b.width),
  }))
  const fallback = byMime.find((g) => !needsFallback(g.mime)) ?? byMime.at(-1)
  if (!fallback) return ''
  const candidates = (group: PictureFile[]) =>
    group.length > 1
      ? `srcset="${group.map((f) => `${encodePath(f.path)} ${f.width}w`).join(', ')}" sizes="100vw"`
      : `srcset="${encodePath(group[0].path)}"`
  const img = [
    `<img src="${encodePath(fallback.files.at(-1)!.path)}"`,
    ...(fallback.files.length > 1 ? [candidates(fallback.files)] : []),
    `width="${size.width}" height="${size.height}" loading="lazy" decoding="async" alt="">`,
  ].join(' ')
  const sources = byMime.filter((g) => g !== fallback).map((g) => `  <source type="${g.mime}" ${candidates(g.files)}>`)
  return sources.length > 0 ? ['<picture>', ...sources, `  ${img}`, '</picture>'].join('\n') : img
}

/** The page of every image's markup that goes next to the exported files. */
export function picturePage(snippets: readonly string[]): string {
  return `<!doctype html>\n<html lang="en">\n<meta charset="utf-8">\n<title>Pictures</title>\n\n${snippets.join('\n\n')}\n`
}
