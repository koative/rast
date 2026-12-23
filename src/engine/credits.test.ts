import { describe, expect, test } from 'bun:test'
import '../../cli/compress'
import { addCredits, readCredits, type Credits } from './credits'
import { FORMATS, getFormat, type FormatId } from './formats'
import { isMarked } from './mark'
import { sniff, type SourceType } from './sniff'
import { encodePixels } from './worker/encode'

const DECODERS = {
  jpeg: () => import('@jsquash/jpeg/decode.js'),
  webp: () => import('@jsquash/webp/decode.js'),
  avif: () => import('@jsquash/avif/decode.js'),
  png: () => import('@jsquash/png/decode.js'),
  'png-lossy': () => import('@jsquash/png/decode.js'),
  jxl: () => import('@jsquash/jxl/decode.js'),
}

const FULL: Credits = {
  creator: ['Zoë <"Ansel"> & Söhne', '山田 太郎', 'Анна 📷'],
  copyright: "© 2026 Koray's & Co. <all rights>",
  credit: 'Agence "É"',
  usage: 'Editorial use only.\nAsk first; &amp; is no entity here.',
  webStatement: 'https://example.com/license?a=1&b=2',
  licensorUrl: 'https://example.com/buy?id=7&x=<y>',
}

type Part = number[] | Uint8Array | string
const utf8 = (text: string) => new TextEncoder().encode(text)
const cat = (...parts: Part[]) => Uint8Array.from(parts.flatMap((p) => [...(typeof p === 'string' ? utf8(p) : p)]))
const be = (n: number, size = 4) => Array.from({ length: size }, (_, i) => Math.floor(n / 256 ** (size - 1 - i)) % 256)
const le = (n: number, size = 4) => be(n, size).reverse()
const text = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes)

/** A camera's EXIF: Make, Artist, Copyright and a GPS directory. */
function exif({ little = true, artist = 'Exif Artist\0', copyright = 'Exif Copyright\0' }: { little?: boolean; artist?: Part; copyright?: Part } = {}) {
  const n = little ? le : be
  const entries: [number, Uint8Array][] = [[0x010f, cat('SecretCam\0')], [0x013b, cat(artist)], [0x8298, cat(copyright)]]
  let dataAt = 8 + 2 + (entries.length + 1) * 12 + 4
  const directory: Part[] = []
  const data: Part[] = []
  for (const [tag, value] of entries) {
    const isInline = value.length <= 4
    directory.push(n(tag, 2), n(2, 2), n(value.length), isInline ? cat(value, [0, 0, 0, 0]).subarray(0, 4) : n(dataAt))
    if (!isInline) dataAt += data.push(value) && value.length
  }
  const gps = cat(n(1, 2), n(0x001d, 2), n(2, 2), n(4), 'GPS!', n(0))
  return cat(little ? 'II' : 'MM', n(42, 2), n(8), n(entries.length + 1, 2), ...directory, n(0x8825, 2), n(4, 2), n(1), n(dataAt), n(0), ...data, gps)
}

const iptcField = (record: number, dataset: number, value: Part) => cat([0x1c, record, dataset], be(cat(value).length, 2), value)
const iptc = (...fields: Uint8Array[]) => {
  const data = cat(...fields)
  // Something else first, with a name of odd length, as Photoshop does.
  return cat('Photoshop 3.0\0', '8BIM', be(0x03ed, 2), [2, 65, 66, 0], be(3), [1, 2, 3, 0], '8BIM', be(0x0404, 2), [0, 0], be(data.length), data, data.length % 2 ? [0] : [])
}

const packet = (body: string, attributes = '') =>
  `<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF><rdf:Description rdf:about="" exif:GPSLatitude="52,31N" ${attributes}>${body}</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`
const XMP = packet('<dc:creator><rdf:Seq><rdf:li>Xmp Creator</rdf:li></rdf:Seq></dc:creator>', 'photoshop:Credit="Xmp Credit"')

const segment = (marker: number, ...data: Part[]) => cat([0xff, marker], be(cat(...data).length + 2, 2), ...data)
const xmpSegment = (xmp: string) => segment(0xe1, 'http://ns.adobe.com/xap/1.0/\0', xmp)
const jpeg = (...segments: Uint8Array[]) => cat([0xff, 0xd8], segment(0xe0, 'JFIF\0', [1, 1, 0, 0, 1, 0, 1, 0, 0]), ...segments, [0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9])

const pngChunk = (type: string, ...data: Part[]) => cat(be(cat(...data).length), type, ...data, [0, 0, 0, 0])
const png = (...chunks: Uint8Array[]) => cat([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10], pngChunk('IHDR', new Uint8Array(13)), pngChunk('IDAT', [1, 2, 3]), ...chunks, pngChunk('IEND'))

const riffChunk = (type: string, data: Part) => cat(type, le(cat(data).length), data, cat(data).length % 2 ? [0] : [])
const webp = (...chunks: Uint8Array[]) => {
  const body = cat('WEBP', riffChunk('VP8X', new Uint8Array(10)), riffChunk('VP8 ', [1, 2, 3]), ...chunks)
  return cat('RIFF', le(body.length), body)
}

const box = (type: string, ...data: Part[]) => cat(be(cat(...data).length + 8), type, ...data)
/** As phones write it: 1 = EXIF in mdat, 2 = XMP in the header's idat box, with the newer item list. */
function heif(brand: string, tiff: Uint8Array, xmp: string) {
  const ftyp = box('ftyp', brand, [0, 0, 0, 0], 'mif1', brand)
  const exifItem = cat(be(6), 'Exif\0\0', tiff)
  const meta = (exifAt: number) =>
    box(
      'meta', [0, 0, 0, 0],
      box('hdlr', new Uint8Array(24)),
      box('iinf', [0, 0, 0, 0], be(2, 2), box('infe', [2, 0, 0, 1], be(1, 2), [0, 0], 'Exif\0'), box('infe', [2, 0, 0, 1], be(2, 2), [0, 0], 'mime\0application/rdf+xml\0')),
      box('idat', '....', xmp),
      box('iloc', [1, 0, 0, 0], [0x44, 0x40], be(2, 2), be(1, 2), be(0, 2), be(0, 2), be(exifAt), be(1, 2), be(0), be(exifItem.length), be(2, 2), be(1, 2), be(0, 2), be(4), be(1, 2), be(0), be(utf8(xmp).length)),
    )
  const headerLength = ftyp.length + meta(0).length
  return cat(ftyp, meta(headerLength + 8), box('mdat', exifItem))
}

const SOURCES: Record<'jpeg' | 'png' | 'webp' | 'avif' | 'heic', (tiff: Uint8Array, xmp: string) => Uint8Array> = {
  jpeg: (tiff, xmp) => jpeg(segment(0xe1, 'Exif\0\0', tiff), xmpSegment(xmp)),
  png: (tiff, xmp) => png(pngChunk('eXIf', tiff), pngChunk('iTXt', 'XML:com.adobe.xmp\0', [0, 0], 'en\0', 'key\0', xmp)),
  webp: (tiff, xmp) => webp(riffChunk('EXIF', tiff), riffChunk('XMP ', xmp)),
  avif: (tiff, xmp) => heif('avif', tiff, xmp),
  heic: (tiff, xmp) => heif('heic', tiff, xmp),
}
const KINDS = Object.keys(SOURCES) as (keyof typeof SOURCES)[]

function picture(hasAlpha: boolean): ImageData {
  const image = new ImageData(33, 21)
  for (let i = 0; i < 33 * 21; i++) image.data.set([i % 251, (i * 7) % 251, 90, hasAlpha && i % 3 === 0 ? 40 : 255], i * 4)
  return image
}
const encode = async (format: FormatId, hasAlpha = false) => new Uint8Array(await (await encodePixels(picture(hasAlpha), format, 80, hasAlpha)).arrayBuffer())

describe('readCredits', () => {
  for (const kind of KINDS) {
    test(`${kind}: EXIF and XMP, the latter first`, () => {
      const file = SOURCES[kind](exif(), XMP)
      expect(sniff(file)).toBe(kind)
      expect(readCredits(file, kind)).toEqual({ creator: ['Xmp Creator'], credit: 'Xmp Credit', copyright: 'Exif Copyright' })
      expect(readCredits(SOURCES[kind](exif({ artist: ' ', copyright: '\0' }), packet('')), kind)).toBeNull()
    })

    test(`${kind}: damaged files never throw or hang`, () => {
      const file = SOURCES[kind](exif(), XMP)
      for (let length = 0; length < file.length; length++) readCredits(file.subarray(0, length), kind)
      let seed = 1
      const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
      for (let round = 0; round < 3000; round++) {
        const broken = file.slice()
        for (let i = 0; i < 4; i++) broken[random(file.length)] = random(3) ? random(256) : 255
        readCredits(broken, kind)
        readCredits(Uint8Array.from({ length: 200 }, () => random(256)), kind)
      }
    })
  }

  for (const little of [true, false]) {
    test(`EXIF, ${little ? 'little' : 'big'} endian`, () => {
      const read = (options: Parameters<typeof exif>[0]) => readCredits(jpeg(segment(0xe1, 'Exif\0\0', exif({ little, ...options }))), 'jpeg')
      expect(read({})).toEqual({ creator: ['Exif Artist'], copyright: 'Exif Copyright' })
      expect(read({ artist: 'Al\0', copyright: 'Photographer\0Editor\0' })).toEqual({ creator: ['Al'], copyright: 'Photographer; Editor' })
      expect(read({ artist: 'Ann; Bob', copyright: [0xa9, 0x20, 0x4a, 0x6f, 0x73, 0xe9] })).toEqual({ creator: ['Ann', 'Bob'], copyright: '© José' })
      expect(read({ artist: '山田', copyright: '© José\0' })).toEqual({ creator: ['山田'], copyright: '© José' })
    })
  }

  test('IPTC: repeated by-lines, both character sets', () => {
    const latin = iptc(iptcField(2, 80, [0x4a, 0x6f, 0x73, 0xe9]), iptcField(2, 80, 'Bob'), iptcField(2, 90, 'Berlin'), iptcField(2, 110, 'Agency'), iptcField(2, 116, 'Mine'))
    expect(readCredits(jpeg(segment(0xed, latin)), 'jpeg')).toEqual({ creator: ['José', 'Bob'], credit: 'Agency', copyright: 'Mine' })
    const unicode = iptc(iptcField(1, 90, '\x1b%G'), iptcField(2, 80, '山田'))
    expect(readCredits(jpeg(segment(0xed, unicode)), 'jpeg')).toEqual({ creator: ['山田'] })
  })

  test('each field comes from XMP, then IPTC, then EXIF', () => {
    const iptcSegment = segment(0xed, iptc(iptcField(2, 80, 'Iptc'), iptcField(2, 110, 'Iptc Credit')))
    const exifSegment = segment(0xe1, 'Exif\0\0', exif())
    const blankCreator = packet('<dc:creator><rdf:Seq><rdf:li> </rdf:li></rdf:Seq></dc:creator>', 'photoshop:Credit="Xmp Credit"')
    expect(readCredits(jpeg(exifSegment, iptcSegment, xmpSegment(XMP)), 'jpeg')).toEqual({ creator: ['Xmp Creator'], credit: 'Xmp Credit', copyright: 'Exif Copyright' })
    expect(readCredits(jpeg(exifSegment, iptcSegment, xmpSegment(blankCreator)), 'jpeg')).toEqual({ creator: ['Iptc'], credit: 'Xmp Credit', copyright: 'Exif Copyright' })
  })

  test('XMP: lists, languages, attributes, entities', () => {
    const read = (body: string, attributes?: string) => readCredits(jpeg(xmpSegment(packet(body, attributes))), 'jpeg')
    expect(
      read(
        `<dc:creator>\n <rdf:Bag><rdf:li>A &amp;amp; &#xE9;&#233;</rdf:li>\n<rdf:li/><rdf:li>B</rdf:li></rdf:Bag></dc:creator>
        <dc:rights><rdf:Alt><rdf:li xml:lang="de">Meins</rdf:li><rdf:li xml:lang='x-default'>Mine</rdf:li></rdf:Alt></dc:rights>
        <plus:Licensor><rdf:Seq><rdf:li plus:LicensorName="Shop" plus:LicensorURL='https://a.example/?a&amp;b'/></rdf:Seq></plus:Licensor>`,
        `photoshop:Credit = 'It&apos;s "us"' xmpRights:WebStatement="https://b.example"`,
      ),
    ).toEqual({ creator: ['A &amp; éé', 'B'], copyright: 'Mine', credit: 'It\'s "us"', webStatement: 'https://b.example', licensorUrl: 'https://a.example/?a&b' })
    // A picture placed inside this one has its own author.
    expect(read('<xmpMM:Pantry><rdf:Bag><rdf:li><dc:creator>Someone else</dc:creator></rdf:li></rdf:Bag></xmpMM:Pantry>')).toBeNull()
    expect(read('<dc:creatorTool>No</dc:creatorTool><dc:rights>&#x110000;&constructor;</dc:rights>')).toEqual({ copyright: '&constructor;' })
  })

  test('large hostile files take no time', () => {
    const files: [Uint8Array, SourceType][] = []
    for (const kind of KINDS) for (const byte of [0, 255]) files.push([new Uint8Array(8 << 20).fill(byte), kind])
    for (const unit of ['<dc:creator>', '<dc:creator ', ' dc:rights="', ' dc:rights  ', '&#1', '<xmpMM:Pantry>', '<rdf:li>', '<']) {
      files.push([png(pngChunk('iTXt', 'XML:com.adobe.xmp\0', [0, 0, 0, 0], '<dc:creator>', unit.repeat((1 << 20) / unit.length), '</dc:creator>')), 'png'])
    }
    for (const [file, kind] of files) {
      const started = performance.now()
      readCredits(file, kind)
      // Quadratic work would take minutes. The margin is for a busy machine.
      expect(performance.now() - started).toBeLessThan(5000)
    }
  }, 60_000)

  test('types without metadata here', () => {
    for (const type of ['gif', 'bmp', 'jxl'] satisfies SourceType[]) expect(readCredits(cat('GIF89a', XMP), type)).toBeNull()
  })
})

describe('addCredits', () => {
  for (const { id } of FORMATS) {
    for (const hasAlpha of [false, true]) {
      test(`${id}${hasAlpha ? ' with transparency' : ''}: still the same picture, recognised, credits read back`, async () => {
        const before = await encode(id, hasAlpha)
        const copy = before.slice()
        const after = addCredits(before, id, FULL)
        expect(before).toEqual(copy)
        const { default: decode } = await DECODERS[id]()
        const [was, is] = [(await decode(before.buffer))!, (await decode(after.buffer))!]
        expect([is.width, is.height]).toEqual([33, 21])
        expect(is.data).toEqual(was.data)
        expect(isMarked(after)).toBe(isMarked(before))
        if (id === 'jxl') {
          expect(after).toBe(before)
          return
        }
        expect(isMarked(after)).toBe(true)
        const type = getFormat(id).ext.replace('jpg', 'jpeg') as SourceType
        expect(sniff(after)).toBe(type)
        expect(readCredits(after, type)).toEqual(FULL)
      })
    }

    test(`${id}: nothing to add, or nothing it knows, changes nothing`, async () => {
      const file = await encode(id)
      expect(addCredits(file, id, { creator: [' '], copyright: '' })).toBe(file)
      const junk = new Uint8Array(300).fill(7)
      expect(addCredits(junk, id, FULL)).toBe(junk)
    })
  }

  test('only the credits of a photo reach the result', async () => {
    const source = jpeg(segment(0xe1, 'Exif\0\0', exif()), xmpSegment(XMP))
    expect(text(source)).toMatch(/SecretCam[^]*GPS!/)
    const credits = readCredits(source, 'jpeg')!
    for (const { id } of FORMATS) expect(text(addCredits(await encode(id), id, credits))).not.toMatch(/SecretCam|GPS|52,31N|exif:/)
  })

  test('the longest credits fit into a JPEG segment', async () => {
    const long = '&'.repeat(5000)
    const file = addCredits(await encode('jpeg'), 'jpeg', { creator: Array(50).fill(long), copyright: long, credit: long, usage: long, webStatement: long, licensorUrl: long })
    const read = readCredits(file, 'jpeg')!
    expect([read.creator!.length, read.creator![19].length, read.licensorUrl!.length]).toEqual([20, 200, 1000])
    // The cut falls between the two halves of a character.
    const emoji = addCredits(await encode('png'), 'png', { copyright: `a${'📷'.repeat(600)}\0\uffff` })
    expect(readCredits(emoji, 'png')!.copyright).toBe(`a${'📷'.repeat(499)}`)
  })

  test('webp: the sizes add up and the text sits between picture and mark', async () => {
    const file = addCredits(await encode('webp', true), 'webp', { copyright: 'x' })
    const view = new DataView(file.buffer)
    expect(view.getUint32(4, true)).toBe(file.length - 8)
    expect(file[20] & 0x14).toBe(0x14)
    const chunks: string[] = []
    let at = 12
    for (; at < file.length; at += 8 + view.getUint32(at + 4, true) + (view.getUint32(at + 4, true) % 2)) chunks.push(text(file.subarray(at, at + 4)))
    expect(at).toBe(file.length)
    expect(chunks.at(0)).toBe('VP8X')
    expect(chunks.slice(-2)).toEqual(['XMP ', 'MADE'])
  })
})
