/** This many photos fit side by side as slices; more become a sheet (Sheet.tsx). */
export const SLICES = 8

/** A finished file as the thread sees it. */
export interface ThreadFile {
  key: string
  url: string
  bytes: number
}

export interface ThreadPhoto {
  id: string
  /** The original. */
  url: string | null
  /** Shown until the original is decoded. */
  thumbUrl: string | null
  width: number
  height: number
  bytes: number
  alpha: boolean
  /** Of the format in play, largest first. */
  files: ThreadFile[]
  /** Where the thread catches: the smallest file that reaches the goal; null while measuring, or when the original stays. */
  stop: string | null
  /** No answer yet. */
  measuring: boolean
  /** The file it hangs on; null = the original. */
  rest: string | null
  /** The files of the three looks, strictest first; [] when a byte limit replaces the looks. */
  marks: (string | null)[]
  /** Heat map drawn over the finished file. */
  heat: string | null
}

/** Where on the window the thread may hang: the original at `top`, `reach` halvings of it at `bottom`. */
export interface Span {
  top: number
  bottom: number
  reach: number
}

/** Halvings from the original to a file, like stops on a lens: equal distances down are equal savings. */
export const stopsTo = (original: number, bytes: number) => Math.max(0, Math.log2(original / bytes))

export const fileOf = (photo: ThreadPhoto, key: string | null) => photo.files.find((f) => f.key === key) ?? null

/** Halvings to the smallest file the thread has to reach, plus `room` below it to pull into. */
export function reachOf(photo: ThreadPhoto, room: number): number {
  const solved = [...photo.marks, photo.stop].flatMap((key) => fileOf(photo, key)?.bytes ?? [])
  return solved.length === 0 ? 4 : stopsTo(photo.bytes, Math.min(...solved)) + room
}

export function heightOf(photo: ThreadPhoto, file: ThreadFile | null, { top, bottom, reach }: Span): number {
  return file ? top + Math.min(1, stopsTo(photo.bytes, file.bytes) / reach) * (bottom - top) : top
}

/** The file whose place is closest to `y`; null = the original. Nothing larger than the original gets a turn. */
export function fileAt(photo: ThreadPhoto, y: number, span: Span): ThreadFile | null {
  const distance = (file: ThreadFile | null) => Math.abs(heightOf(photo, file, span) - y)
  return photo.files.filter((f) => f.bytes < photo.bytes).reduce<ThreadFile | null>((a, f) => (distance(f) < distance(a) ? f : a), null)
}

/** The next file down (1) or up (-1) from `key`, for the arrow keys; stays put at either end. */
export function stepFrom(photo: ThreadPhoto, key: string | null, dir: 1 | -1): string | null {
  const from = fileOf(photo, key)?.bytes ?? photo.bytes
  const smaller = photo.files.filter((f) => f.bytes < photo.bytes)
  if (dir > 0) return smaller.find((f) => f.bytes < from)?.key ?? key
  return smaller.findLast((f) => f.bytes > from)?.key ?? null
}
