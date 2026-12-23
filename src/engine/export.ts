import { downloadZip as makeZipResponse } from 'client-zip'
import { NAME } from '../brand'

export interface ExportEntry {
  path: string
  blob: Blob
  lastModified?: Date
}

declare global {
  interface Window {
    showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite'; id?: string }) => Promise<FileSystemDirectoryHandle>
  }
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  document.body.append(a)
  a.click()
  a.remove()
  // The download has started reading the URL by the next task; give slow browsers a margin.
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

/** Segments safe for zip entries and real filesystems: no '..', '.', empty or reserved characters. */
function sanitizeSegments(path: string): string[] {
  const segments = path
    .toWellFormed()
    .split(/[/\\]+/)
    .map((seg) =>
      seg
        // Control characters are invalid in Windows filenames and zip readers; replacing them is the point.
        // oxlint-disable-next-line no-control-regex
        .replace(/[\u0000-\u001f<>:"|?*]/g, '_')
        .replace(/[. ]+$/, '')
        .trim(),
    )
    .filter((seg) => seg !== '' && seg !== '.' && seg !== '..')
  return segments.length > 0 ? segments : ['file']
}

/** The paths entries are really written at: safe everywhere and unique. Doing it twice changes nothing. */
export function finalPaths<T extends { path: string }>(entries: readonly T[]): T[] {
  return dedupePaths(entries.map((e) => ({ ...e, path: sanitizeSegments(e.path).join('/') })))
}

/** Stored (uncompressed) zip; image payloads are already compressed. Paths keep the folder tree. */
export async function downloadZip(entries: ExportEntry[], zipName: string): Promise<void> {
  const files = finalPaths(entries).map((e) => ({ name: e.path, input: e.blob, lastModified: e.lastModified }))
  const blob = await makeZipResponse(files).blob()
  downloadBlob(blob, /\.zip$/i.test(zipName) ? zipName : `${zipName}.zip`)
}

export const canSaveToDirectory: boolean = typeof window !== 'undefined' && 'showDirectoryPicker' in window

/** Asks for a folder to save into; null if cancelled. Browsers only allow it shortly after a click, so ask before any work. */
export async function pickDirectory(): Promise<FileSystemDirectoryHandle | null> {
  const picker = window.showDirectoryPicker
  if (!picker) throw new Error('Saving to a folder is not supported in this browser')
  try {
    return await picker({ mode: 'readwrite', id: 'rast-export' })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return null
    throw err
  }
}

/** Whether writing the files into a folder would replace one of the images they were made from. */
async function holdsSource(root: FileSystemDirectoryHandle, files: readonly ExportEntry[], sources: readonly File[]): Promise<boolean> {
  for (const { path } of files) {
    const segments = path.split('/')
    const name = segments.pop() as string
    try {
      let dir = root
      for (const segment of segments) dir = await dir.getDirectoryHandle(segment)
      const there = await (await dir.getFileHandle(name)).getFile()
      if (sources.some((s) => s.size === there.size && s.lastModified === there.lastModified)) return true
    } catch (err) {
      // Nothing there, or a folder: no source to lose. Anything else would fail the export as well.
      if (!(err instanceof DOMException && (err.name === 'NotFoundError' || err.name === 'TypeMismatchError'))) throw err
    }
  }
  return false
}

/**
 * Writes entries under a directory, creating nested folders. When that would replace one of the sources, all of them
 * go into a folder of their own, so names in the exported HTML stay right. Returns that folder's name, or null.
 */
export async function saveToDirectory(picked: FileSystemDirectoryHandle, entries: ExportEntry[], sources: readonly File[]): Promise<string | null> {
  const files = finalPaths(entries)
  let root = picked
  let folder: string | null = null
  for (let n = 1; await holdsSource(root, files, sources); n++) {
    folder = n === 1 ? NAME.toLowerCase() : `${NAME.toLowerCase()} (${n})`
    root = await picked.getDirectoryHandle(folder, { create: true })
  }
  const dirs = new Map<string, Promise<FileSystemDirectoryHandle>>([['', Promise.resolve(root)]])
  const dirFor = (segments: string[]): Promise<FileSystemDirectoryHandle> => {
    const key = segments.join('/')
    let handle = dirs.get(key)
    if (!handle) {
      handle = dirFor(segments.slice(0, -1)).then((parent) =>
        parent.getDirectoryHandle(segments[segments.length - 1], { create: true }),
      )
      dirs.set(key, handle)
    }
    return handle
  }
  for (const entry of files) {
    const segments = entry.path.split('/')
    const name = segments.pop() as string
    const dir = await dirFor(segments)
    const fileHandle = await dir.getFileHandle(name, { create: true })
    const writable = await fileHandle.createWritable()
    try {
      await writable.write(entry.blob)
      await writable.close()
    } catch (err) {
      await writable.abort().catch(() => {})
      throw err
    }
  }
  return folder
}

/**
 * Same path twice -> 'name (2).ext', 'name (3).ext', … Case-insensitive, never steals an existing path, and
 * never gives a file the name of a folder in the tree (renaming the file, since a folder rename moves its contents).
 */
export function dedupePaths<T extends { path: string }>(entries: T[]): T[] {
  const original = new Set(entries.map((e) => e.path.toLowerCase()))
  const taken = new Set<string>()
  for (const { path } of entries) {
    for (let i = path.indexOf('/'); i !== -1; i = path.indexOf('/', i + 1)) taken.add(path.slice(0, i).toLowerCase())
  }
  return entries.map((entry) => {
    const key = entry.path.toLowerCase()
    if (!taken.has(key)) {
      taken.add(key)
      return entry
    }
    const slash = entry.path.lastIndexOf('/')
    const dot = entry.path.lastIndexOf('.')
    const splitAt = dot > slash + 1 ? dot : entry.path.length
    const stem = entry.path.slice(0, splitAt)
    const ext = entry.path.slice(splitAt)
    for (let n = 2; ; n++) {
      const candidate = `${stem} (${n})${ext}`
      const candidateKey = candidate.toLowerCase()
      if (taken.has(candidateKey) || original.has(candidateKey)) continue
      taken.add(candidateKey)
      return { ...entry, path: candidate }
    }
  })
}
