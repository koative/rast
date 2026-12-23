import { describe, expect, test } from 'bun:test'
import { pictureMarkup } from './picture'

const size = { width: 2560, height: 1440 }

describe('pictureMarkup', () => {
  test('a source per modern type with its widths, and the universal file in the img', () => {
    const files = [
      { path: 'a/photo.avif', mime: 'image/avif', width: 2560 },
      { path: 'a/photo-960.avif', mime: 'image/avif', width: 960 },
      { path: 'a/photo.jpg', mime: 'image/jpeg', width: 2560 },
    ]
    expect(pictureMarkup(files, size)).toBe(
      `<picture>
  <source type="image/avif" srcset="a/photo-960.avif 960w, a/photo.avif 2560w" sizes="100vw">
  <img src="a/photo.jpg" width="2560" height="1440" loading="lazy" decoding="async" alt="">
</picture>`,
    )
  })

  test('only universal files: the img carries the widths itself', () => {
    const files = [
      { path: 'p-960.jpg', mime: 'image/jpeg', width: 960 },
      { path: 'p.jpg', mime: 'image/jpeg', width: 2560 },
    ]
    expect(pictureMarkup(files, size)).toBe(
      '<img src="p.jpg" srcset="p-960.jpg 960w, p.jpg 2560w" sizes="100vw" width="2560" height="1440" loading="lazy" decoding="async" alt="">',
    )
  })

  test('a lone modern file is named by the img: nothing else exists to fall back to', () => {
    const html = pictureMarkup([{ path: 'p.avif', mime: 'image/avif', width: 2560 }], size)
    expect(html).toStartWith('<img src="p.avif" width')
    expect(html).not.toContain('source')
  })

  test('file names cannot leave the attribute or split the srcset', () => {
    const path = 'my shots/a, b "c" <d> & \'e\' ü #1?.avif'
    const html = pictureMarkup([{ path, mime: 'image/avif', width: 1 }, { path: 'x.jpg', mime: 'image/jpeg', width: 1 }], size)
    const [, srcset] = /srcset="([^"]*)"/.exec(html)!
    expect(srcset).not.toMatch(/[\s,<>&]/)
    expect(decodeURIComponent(srcset)).toBe(path)
  })

  test('no files, no markup', () => {
    expect(pictureMarkup([], size)).toBe('')
  })
})
