import type { FormatId } from '../formats'
import { createScorer, type Scorer } from '../look'
import { flatten } from './encode'

/**
 * Compares outputs with the reference pixels. An image with transparency is judged over white and over black and
 * the lower score counts; JPEG, which flattens onto white, only over white. Scorers are made on first use.
 */
export class Judge {
  readonly image: ImageData
  readonly hasAlpha: boolean
  #scorers = new Map<number, Scorer>()

  constructor(image: ImageData, hasAlpha: boolean) {
    this.image = image
    this.hasAlpha = hasAlpha
  }

  score(output: ImageData, format: FormatId): number {
    return Math.min(...this.#over(output, format, (scorer, pixels) => scorer.score(pixels)))
  }

  /** One byte per cell, the stronger difference of the backdrops. */
  diffMap(output: ImageData, format: FormatId): { data: Uint8Array; width: number; height: number } {
    const [map, other] = this.#over(output, format, (scorer, pixels) => scorer.diffMap(pixels))
    if (other) for (let i = 0; i < map.data.length; i++) map.data[i] = Math.max(map.data[i], other.data[i])
    return map
  }

  free(): void {
    for (const scorer of this.#scorers.values()) scorer.free()
    this.#scorers.clear()
  }

  #over<T>(output: ImageData, format: FormatId, compare: (scorer: Scorer, pixels: Uint8ClampedArray) => T): T[] {
    const { image, hasAlpha } = this
    const backdrops = hasAlpha && format !== 'jpeg' ? [255, 0] : [255]
    return backdrops.map((backdrop) => {
      const pixels = (of: ImageData) => (hasAlpha ? flatten(of, backdrop) : of).data
      let scorer = this.#scorers.get(backdrop)
      if (!scorer) {
        scorer = createScorer(pixels(image), image.width, image.height)
        this.#scorers.set(backdrop, scorer)
      }
      return compare(scorer, pixels(output))
    })
  }
}
