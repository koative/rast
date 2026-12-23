// Codec adapters. Every codec is a dynamic import on purpose: the wasm for a format loads only
// the first time that format is encoded, so unused codecs never download.
import { addCredits, type Credits } from '../credits'
import { getFormat, MAX_WEBP, type FormatId } from '../formats'
import { mark } from '../mark'

/** 8 takes half the time, but the files come out 20 to 36% larger. */
const AVIF_SPEED = 6
const JXL_EFFORT = 7
const OXIPNG_LEVEL = 2

/** Opaque copy composited onto a grey level (255 = white). */
export function flatten(image: ImageData, backdrop: number): ImageData {
  const src = image.data
  const out = new Uint8ClampedArray(src.length)
  for (let i = 0; i < src.length; i += 4) {
    const a = src[i + 3]
    const behind = backdrop * (255 - a)
    // Uint8ClampedArray rounds on store.
    out[i] = (src[i] * a + behind) / 255
    out[i + 1] = (src[i + 1] * a + behind) / 255
    out[i + 2] = (src[i + 2] * a + behind) / 255
    out[i + 3] = 255
  }
  return new ImageData(out, image.width, image.height)
}

let liqReady: Promise<unknown> | undefined

async function quantizeToPng(image: ImageData, maxQuality: number): Promise<ArrayBuffer> {
  const liq = await import('libimagequant-wasm/wasm/libimagequant_wasm.js')
  liqReady ??= liq.default()
  await liqReady
  const quantizer = new liq.ImageQuantizer()
  try {
    quantizer.setQuality(0, maxQuality)
    quantizer.setMaxColors(256)
    const result = quantizer.quantizeImage(image.data, image.width, image.height)
    try {
      const indices = result.getPaletteIndices(image.data, image.width, image.height)
      const png = liq.encode_palette_to_png(indices, result.getPalette(), image.width, image.height)
      // wasm-bindgen hands back a JS-owned array; reuse its buffer unless it is a view into a larger one.
      const whole = png.byteOffset === 0 && png.byteLength === png.buffer.byteLength
      return (whole ? png.buffer : png.slice().buffer) as ArrayBuffer
    } finally {
      result.free()
    }
  } finally {
    quantizer.free()
  }
}

async function optimisePng(png: ArrayBuffer | ImageData): Promise<ArrayBuffer> {
  const { default: optimise } = await import('@jsquash/oxipng/optimise.js')
  return optimise(png, { level: OXIPNG_LEVEL, interlace: false })
}

/** Encode pixels at one quality (which lossless png ignores). `credits`: whose picture it is, which goes into the file. */
export async function encodePixels(image: ImageData, format: FormatId, quality: number, hasAlpha: boolean, credits: Credits | null = null): Promise<Blob> {
  let bytes: ArrayBuffer
  switch (format) {
    case 'jpeg': {
      const { default: encode } = await import('@jsquash/jpeg/encode.js')
      // JPEG has no alpha: transparent areas must not turn into their hidden RGB.
      bytes = await encode(hasAlpha ? flatten(image, 255) : image, { quality })
      break
    }
    case 'webp': {
      if (Math.max(image.width, image.height) > MAX_WEBP) throw new Error('WebP ends at 16,383 pixels a side.')
      const { default: encode } = await import('@jsquash/webp/encode.js')
      bytes = await encode(image, { quality })
      break
    }
    case 'avif': {
      const { default: encode } = await import('@jsquash/avif/encode.js')
      bytes = await encode(image, { quality, speed: AVIF_SPEED })
      break
    }
    case 'jxl': {
      const { default: encode } = await import('@jsquash/jxl/encode.js')
      bytes = await encode(image, { quality, effort: JXL_EFFORT })
      break
    }
    case 'png':
      // optimise(ImageData) runs oxipng's raw path: encode + optimise in one pass, still lossless.
      bytes = await optimisePng(image)
      break
    case 'png-lossy': {
      bytes = await optimisePng(await quantizeToPng(image, quality))
      break
    }
  }
  const marked = mark(new Uint8Array(bytes), format, image, hasAlpha) as Uint8Array<ArrayBuffer>
  return new Blob([credits ? addCredits(marked, format, credits) : marked], { type: getFormat(format).mime })
}
