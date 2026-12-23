/** Crops already cut, by picture and size; the oldest go first. */
const cut = new Map<string, Promise<ImageBitmap | null>>()
const KEEP = 160
/** One at a time: each needs the whole picture decoded for a moment. */
let queue: Promise<unknown> = Promise.resolve()

/** `width` x `height` pixels of a picture around a spot, not scaled; null when it can't be read (any more). */
export function cropOf(url: string, spot: { x: number; y: number }, width: number, height: number): Promise<ImageBitmap | null> {
  const key = `${url} ${spot.x} ${spot.y} ${width} ${height}`
  let crop = cut.get(key)
  if (!crop) {
    crop = queue.then(async () => {
      try {
        const img = new Image()
        img.src = url
        await img.decode()
        const [w, h] = [Math.min(width, img.naturalWidth), Math.min(height, img.naturalHeight)]
        const at = (middle: number, size: number, whole: number) => Math.round(Math.min(whole - size, Math.max(0, middle - size / 2)))
        return await createImageBitmap(img, at(spot.x, w, img.naturalWidth), at(spot.y, h, img.naturalHeight), w, h)
      } catch {
        return null
      }
    })
    queue = crop
    cut.set(key, crop)
    if (cut.size > KEEP) cut.delete(cut.keys().next().value!)
  }
  return crop
}
