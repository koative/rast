import type { PatchRect } from './protocol'

/** Images up to this size are searched whole. */
const SAMPLE_ABOVE = 1_000_000
const TILE = 256
/** A fifth of the image, within 0.4 to 1 MP: enough that the full encode it leads to rarely needs correcting. */
const tileCount = (pixels: number) => Math.min(16, Math.max(6, Math.round(pixels / 5 / TILE ** 2)))
/** The largest block any of the codecs works in (AV1 superblock): tiles cut elsewhere would add artifacts of their own. */
const BLOCK = 64

/**
 * Up to 1 MP that stands in for a large image while searching for a quality: tiles spread evenly over it, the
 * one nearest the detail crop moved onto it, joined into one image. null when the image is small enough itself.
 */
export function sampleOf(image: ImageData, detail: PatchRect): ImageData | null {
  const { width, height } = image
  if (width * height <= SAMPLE_ABOVE) return null
  const tileW = Math.min(TILE, width)
  const tileH = Math.min(TILE, height)
  const tiles = tileCount(width * height)
  const fit = (count: number, max: number) => Math.min(max, Math.max(1, Math.round(count)))
  const columns = fit(Math.sqrt((tiles * width) / height), Math.min(tiles, Math.floor(width / tileW)))
  const rows = fit(tiles / columns, Math.floor(height / tileH))
  const detailColumn = Math.min(columns - 1, Math.floor(((detail.x + detail.size / 2) / width) * columns))
  const detailRow = Math.min(rows - 1, Math.floor(((detail.y + detail.size / 2) / height) * rows))
  const onBlock = (at: number, max: number) => Math.floor(Math.min(max, Math.max(0, at)) / BLOCK) * BLOCK

  const out = new ImageData(columns * tileW, rows * tileH)
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const onDetail = row === detailRow && column === detailColumn
      const x = onBlock(onDetail ? detail.x : ((column + 0.5) * width) / columns - tileW / 2, width - tileW)
      const y = onBlock(onDetail ? detail.y : ((row + 0.5) * height) / rows - tileH / 2, height - tileH)
      for (let line = 0; line < tileH; line++) {
        const from = ((y + line) * width + x) * 4
        const to = ((row * tileH + line) * out.width + column * tileW) * 4
        out.data.set(image.data.subarray(from, from + tileW * 4), to)
      }
    }
  }
  return out
}
