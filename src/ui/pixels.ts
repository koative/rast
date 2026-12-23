/** Pixels all decoded pictures may hold together, at four bytes each. */
export const BUDGET = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0 ? 16e6 : 48e6

export interface Wanted {
  url: string
  /** Pixels in the whole picture. */
  area: number
  /** Pixels to settle for once the budget is spent. */
  atLeast: number
}

/** Decoded pictures ready to draw. Large photos are held smaller when there is no room for all of them at full size. */
export class Pixels {
  #have = new Map<string, { bitmap: ImageBitmap; area: number }>()
  #wanted = new Map<string, number>()
  #loading = new Set<string>()
  #failed = new Set<string>()
  #onReady: () => void

  constructor(onReady: () => void) {
    this.#onReady = onReady
  }

  get(url: string | null | undefined): ImageBitmap | undefined {
    return url ? this.#have.get(url)?.bitmap : undefined
  }

  /** Loads these, the first ones first and largest, and lets go of everything else. */
  want(list: readonly Wanted[]): void {
    this.#wanted.clear()
    let used = 0
    for (const { url, area, atLeast } of list) {
      if (this.#wanted.has(url)) continue
      const take = used + area <= BUDGET ? area : Math.min(area, atLeast)
      used += take
      this.#wanted.set(url, take)
    }
    for (const [url, { bitmap }] of this.#have) {
      if (this.#wanted.has(url)) continue
      bitmap.close()
      this.#have.delete(url)
    }
    this.#pump()
  }

  #pump(): void {
    for (const [url, area] of this.#wanted) {
      if (this.#loading.size >= 3) return
      if (this.#loading.has(url) || this.#failed.has(url) || (this.#have.get(url)?.area ?? 0) >= area) continue
      this.#loading.add(url)
      void this.#load(url, area)
    }
  }

  async #load(url: string, area: number): Promise<void> {
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      const { naturalWidth: width, naturalHeight: height } = img
      const scale = Math.sqrt(area / (width * height))
      const smaller = { resizeWidth: Math.round(width * scale), resizeHeight: Math.round(height * scale), resizeQuality: 'high' } as const
      const bitmap = await (scale < 1 ? createImageBitmap(img, smaller) : createImageBitmap(img))
      if (this.#wanted.has(url)) {
        this.#have.get(url)?.bitmap.close()
        this.#have.set(url, { bitmap, area })
      } else bitmap.close()
    } catch {
      // Gone (a dropped result) or unreadable: the picture before it stays on screen.
      this.#failed.add(url)
    }
    this.#loading.delete(url)
    this.#onReady()
    this.#pump()
  }
}
