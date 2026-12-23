import type { FormatId } from './formats'
import { crc32, join, u32 } from './mark.ts'
import type { SourceType } from './sniff'

/**
 * Who made a photo and on what terms it may be used: the only metadata that travels from a source into its results.
 * Location, camera data and thumbnails stay behind. Sources can be damaged or hostile, so reading past the end gives
 * zeros instead of throwing, and every walk moves forward with each step.
 */
export interface Credits {
  creator?: string[]
  copyright?: string
  credit?: string
  usage?: string
  webStatement?: string
  licensorUrl?: string
}

/** Together these keep the packet within the 64 KB of a JPEG segment, whatever has to be escaped. */
const MAX_TEXT = 1000
const MAX_NAME = 200
const MAX_NAMES = 20
/** Real packets take a few KB; the largest carry an editing history behind the fields that matter here. */
const MAX_XMP = 1 << 20

const XMP_JPEG = 'http://ns.adobe.com/xap/1.0/\0'
const XMP_PNG = 'XML:com.adobe.xmp\0'
const XMP_MIME = 'application/rdf+xml\0'

const ascii = (bytes: Uint8Array, at: number, length: number) => String.fromCharCode(...bytes.subarray(at, at + length))

function has(bytes: Uint8Array, at: number, text: string): boolean {
  for (let i = 0; i < text.length; i++) if (bytes[at + i] !== text.charCodeAt(i)) return false
  return true
}

function uint(bytes: Uint8Array, at: number, size: number, little = false): number {
  let n = 0
  for (let i = 0; i < size; i++) n = n * 256 + (bytes[at + (little ? size - 1 - i : i)] ?? 0)
  return n
}

/** Trimmed, cut to length, without the characters XML forbids; empty values are gone. */
function tidy(credits: Credits): Credits {
  const clean = (text = '', max = MAX_TEXT) =>
    text.replace(/[^\P{Cc}\t\n]|[\ufffe\uffff]/gu, '').trim().slice(0, max).replace(/[\ud800-\udbff]$/, '').trim()
  const { creator, ...texts } = credits
  const names = (creator ?? []).map((name) => clean(name, MAX_NAME)).filter(Boolean).slice(0, MAX_NAMES)
  const filled = Object.entries(texts).map(([key, text]) => [key, clean(text)]).filter(([, text]) => text)
  return { ...(names.length > 0 && { creator: names }), ...Object.fromEntries(filled) }
}

// --- What the three kinds of metadata say

/** EXIF: Artist and Copyright. */
function fromExif(tiff: Uint8Array): Credits {
  const little = has(tiff, 0, 'II')
  if (uint(tiff, 2, 2, little) !== 42) return {}
  const credits: Credits = {}
  const ifd = uint(tiff, 4, 4, little)
  const count = uint(tiff, ifd, 2, little)
  for (let i = 0, at = ifd + 2; i < count && at < tiff.length; i++, at += 12) {
    const tag = uint(tiff, at, 2, little)
    if (tag !== 0x013b && tag !== 0x8298) continue
    const size = uint(tiff, at + 4, 4, little)
    const start = size > 4 ? uint(tiff, at + 8, 4, little) : at + 8
    const value = tiff.subarray(start, start + Math.min(size, MAX_TEXT * 4))
    let text: string
    try {
      // Officially ASCII. Programs write UTF-8, older ones Latin-1.
      text = new TextDecoder('utf-8', { fatal: true }).decode(value)
    } catch {
      text = new TextDecoder('latin1').decode(value)
    }
    const parts = text.split('\0')
    if (tag === 0x013b) credits.creator ??= parts[0].split(';')
    // The photographer's copyright, then the editor's.
    else credits.copyright ??= parts.slice(0, 2).filter((part) => part.trim()).join('; ')
  }
  return credits
}

function fromIptc(data: Uint8Array): Credits {
  const creator: string[] = []
  const credits: Credits = { creator }
  let charset = 'latin1'
  for (let at = 0; data[at] === 0x1c; ) {
    const size = uint(data, at + 3, 2)
    const value = data.subarray(at + 5, at + 5 + size)
    const text = () => new TextDecoder(charset).decode(value)
    // Record and dataset as one number.
    switch (uint(data, at + 1, 2)) {
      case 0x015a:
        if (has(value, 0, '\x1b%G')) charset = 'utf-8'
        break
      case 0x0250:
        creator.push(text())
        break
      case 0x0274:
        credits.copyright = text()
        break
      case 0x026e:
        credits.credit = text()
    }
    at += 5 + size
  }
  return credits
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const unescapeXml = (text: string) =>
  text.replace(/&(?:(amp|lt|gt|quot|apos)|#(\d+)|#x([\da-fA-F]+));/g, (_, name, dec, hex) => {
    const code = dec ? parseInt(dec, 10) : parseInt(hex, 16)
    return name ? ENTITIES[name] : code <= 0x10ffff ? String.fromCodePoint(code) : ''
  })

/** Every element of a name. By plain search, because a regular expression can be made to take forever here. */
function elements(xml: string, name: string): { tag: string; body: string }[] {
  const found: { tag: string; body: string }[] = []
  for (let at = 0; ; ) {
    const start = xml.indexOf(`<${name}`, at)
    const open = start < 0 ? -1 : xml.indexOf('>', start)
    if (open < 0) return found
    const tag = xml.slice(start, open)
    at = open + 1
    if (!/[\s/>]/.test(xml[start + name.length + 1])) continue
    const close = tag.endsWith('/') ? at : xml.indexOf(`</${name}>`, at)
    if (close < 0) return found
    found.push({ tag, body: xml.slice(at, close) })
    at = close
  }
}

function attribute(xml: string, name: string): string {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(xml)
  return unescapeXml(match?.[1] ?? match?.[2] ?? '')
}

/** A property as an element, a list (default language first) or an attribute. */
function values(xml: string, name: string): string[] {
  const [property] = elements(xml, name)
  if (!property) return [attribute(xml, name)]
  const isDefault = (item: { tag: string }) => Number(item.tag.includes('x-default'))
  const items = elements(property.body, 'rdf:li').sort((a, b) => isDefault(b) - isDefault(a))
  return (items.length > 0 ? items : [property]).map(({ tag, body }) => unescapeXml(body.replace(/<[^<>]*>/g, '')) || attribute(tag, 'rdf:resource'))
}

// shortcut: expects the usual prefixes (dc:, plus: ...), which every known program writes; resolve xmlns if one does not.
function fromXmp(packet: Uint8Array): Credits {
  const whole = new TextDecoder().decode(packet.subarray(0, MAX_XMP))
  // Pictures placed in this one bring their own authors along.
  const xml = whole.replace(elements(whole, 'xmpMM:Pantry')[0]?.body ?? '', '')
  const one = (name: string) => values(xml, name).find((value) => value.trim())
  return {
    creator: values(xml, 'dc:creator'),
    copyright: one('dc:rights'),
    credit: one('photoshop:Credit'),
    usage: one('xmpRights:UsageTerms'),
    webStatement: one('xmpRights:WebStatement'),
    licensorUrl: one('plus:LicensorURL'),
  }
}

// --- Where each file type keeps them

type Blocks = Partial<Record<'exif' | 'iptc' | 'xmp', Uint8Array>>

function jpegBlocks(bytes: Uint8Array): Blocks {
  const found: Blocks = {}
  for (let at = 2; bytes[at] === 0xff; ) {
    while (bytes[at + 1] === 0xff) at++
    const marker = bytes[at + 1]
    // The picture itself starts here.
    if (marker === 0xda || marker === 0xd9) break
    const end = at + 2 + uint(bytes, at + 2, 2)
    const data = bytes.subarray(at + 4, end)
    if (marker === 0xe1 && has(data, 0, 'Exif\0\0')) found.exif ??= data.subarray(6)
    if (marker === 0xe1 && has(data, 0, XMP_JPEG)) found.xmp ??= data.subarray(XMP_JPEG.length)
    if (marker === 0xed && has(data, 0, 'Photoshop 3.0\0')) {
      for (let res = 14; has(data, res, '8BIM'); ) {
        // A name with its length in front, padded to an even size, then the data, padded too.
        const start = res + 6 + ((data[res + 6] + 2) & ~1) + 4
        const size = uint(data, start - 4, 4)
        if (uint(data, res + 4, 2) === 0x0404) found.iptc ??= data.subarray(start, start + size)
        res = start + size + (size % 2)
      }
    }
    at = end
  }
  return found
}

function pngBlocks(bytes: Uint8Array): Blocks {
  const found: Blocks = {}
  for (let at = 8; at < bytes.length; at += 12 + uint(bytes, at, 4)) {
    const data = bytes.subarray(at + 8, at + 8 + uint(bytes, at, 4))
    if (has(bytes, at + 4, 'eXIf')) found.exif ??= data
    // Not compressed: a zero follows the keyword. Language and translated keyword end with a zero each.
    if (has(bytes, at + 4, 'iTXt') && has(data, 0, `${XMP_PNG}\0`)) {
      const language = data.indexOf(0, XMP_PNG.length + 2)
      found.xmp ??= data.subarray(data.indexOf(0, language + 1) + 1)
    }
  }
  return found
}

function webpBlocks(bytes: Uint8Array): Blocks {
  const found: Blocks = {}
  for (let at = 12; at < bytes.length; ) {
    const size = uint(bytes, at + 4, 4, true)
    const data = bytes.subarray(at + 8, at + 8 + size)
    // Some programs keep the prefix it has in a JPEG.
    if (has(bytes, at, 'EXIF')) found.exif ??= data.subarray(has(data, 0, 'Exif\0\0') ? 6 : 0)
    if (has(bytes, at, 'XMP ')) found.xmp ??= data
    at += 8 + size + (size % 2)
  }
  return found
}

interface Box {
  type: string
  start: number
  body: number
  end: number
}

function* boxes(bytes: Uint8Array, start: number, end: number): Generator<Box> {
  for (let at = start; at + 8 <= end; ) {
    const long = uint(bytes, at, 4) === 1
    const body = at + (long ? 16 : 8)
    const next = at + (long ? uint(bytes, at + 8, 8) : uint(bytes, at, 4) || end - at)
    if (next < body || next > end) return
    yield { type: ascii(bytes, at + 4, 4), start: at, body, end: next }
    at = next
  }
}

function findBox(bytes: Uint8Array, type: string, start: number, end: number): Box | undefined {
  for (const box of boxes(bytes, start, end)) if (box.type === type) return box
}

/** The items of a HEIF file by id. shortcut: only the first piece of each; join the rest if a program ever splits metadata. */
function heifItems(bytes: Uint8Array, iloc: Box, idat = 0): Map<number, Uint8Array> {
  const items = new Map<number, Uint8Array>()
  const version = bytes[iloc.body]
  const [offsetSize, lengthSize, baseSize, last] = [12, 8, 4, 0].map((shift) => (uint(bytes, iloc.body + 4, 2) >> shift) & 15)
  const indexSize = version > 0 ? last : 0
  const idSize = version < 2 ? 2 : 4
  const count = uint(bytes, iloc.body + 6, idSize)
  for (let i = 0, at = iloc.body + 6 + idSize; i < count && at < iloc.end; i++) {
    const id = uint(bytes, at, idSize)
    // Newer versions can also keep an item inside the header, in the idat box.
    const origin = version > 0 && (bytes[at + idSize + 1] & 15) === 1 ? idat : 0
    at += idSize + (version > 0 ? 4 : 2)
    const pieces = at + baseSize + 2
    const start = origin + uint(bytes, at, baseSize) + uint(bytes, pieces + indexSize, offsetSize)
    items.set(id, bytes.subarray(start, start + uint(bytes, pieces + indexSize + offsetSize, lengthSize)))
    at = pieces + uint(bytes, at + baseSize, 2) * (indexSize + offsetSize + lengthSize)
  }
  return items
}

function heifBlocks(bytes: Uint8Array): Blocks {
  const found: Blocks = {}
  const meta = findBox(bytes, 'meta', 0, bytes.length)
  const part = (type: string) => meta && findBox(bytes, type, meta.body + 4, meta.end)
  const [iinf, iloc] = [part('iinf'), part('iloc')]
  if (!iinf || !iloc) return found
  const items = heifItems(bytes, iloc, part('idat')?.body)
  for (const { body, end } of boxes(bytes, iinf.body + (bytes[iinf.body] > 0 ? 8 : 6), iinf.end)) {
    const idSize = bytes[body] === 2 ? 2 : 4
    const data = items.get(uint(bytes, body + 4, idSize))
    const type = body + 6 + idSize
    // Starts with the distance to the TIFF header.
    if (data && has(bytes, type, 'Exif')) found.exif ??= data.subarray(4 + uint(data, 0, 4))
    if (data && has(bytes, type, 'mime') && ascii(bytes, type, Math.min(end - type, 200)).includes(XMP_MIME)) found.xmp ??= data
  }
  return found
}

const BLOCKS: Partial<Record<SourceType, (bytes: Uint8Array) => Blocks>> = {
  jpeg: jpegBlocks,
  png: pngBlocks,
  webp: webpBlocks,
  avif: heifBlocks,
  heic: heifBlocks,
}

/** null when the file names nobody. Never throws on damaged files. */
export function readCredits(bytes: Uint8Array, type: SourceType): Credits | null {
  const { exif, iptc, xmp } = BLOCKS[type]?.(bytes) ?? {}
  const credits: Credits = {
    ...(exif && tidy(fromExif(exif))),
    ...(iptc && tidy(fromIptc(iptc))),
    ...(xmp && tidy(fromXmp(xmp))),
  }
  return Object.keys(credits).length > 0 ? credits : null
}

// --- Writing

const u16 = (n: number) => u32(n).slice(2)

const NAMESPACES = {
  dc: 'http://purl.org/dc/elements/1.1/',
  photoshop: 'http://ns.adobe.com/photoshop/1.0/',
  xmpRights: 'http://ns.adobe.com/xap/1.0/rights/',
  plus: 'http://ns.useplus.org/ldf/xmp/1.0/',
}

function toXmp(credits: Credits): Uint8Array {
  const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const element = (name: string, text: string | undefined, before = '', after = '') => (text ? `<${name}>${before}${text}${after}</${name}>` : '')
  const plain = (name: string, text = '') => element(name, escape(text))
  const localised = (name: string, text = '') => element(name, escape(text), '<rdf:Alt><rdf:li xml:lang="x-default">', '</rdf:li></rdf:Alt>')
  const body = [
    element('dc:creator', credits.creator?.map((name) => plain('rdf:li', name)).join(''), '<rdf:Seq>', '</rdf:Seq>'),
    localised('dc:rights', credits.copyright),
    plain('photoshop:Credit', credits.credit),
    localised('xmpRights:UsageTerms', credits.usage),
    plain('xmpRights:WebStatement', credits.webStatement),
    // With WebStatement, what Google's "Licensable" badge looks for.
    element('plus:Licensor', plain('plus:LicensorURL', credits.licensorUrl), '<rdf:Seq><rdf:li rdf:parseType="Resource">', '</rdf:li></rdf:Seq>'),
  ].join('')
  const used = Object.entries(NAMESPACES).filter(([prefix]) => body.includes(`<${prefix}:`))
  return join(
    '<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/">',
    '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about=""',
    used.map(([prefix, uri]) => ` xmlns:${prefix}="${uri}"`).join(''),
    `>${body}</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="r"?>`,
  )
}

/**
 * A metadata item that describes the main one, as libavif itself writes it. Its text sits right behind the header, so
 * everything after that moves and the offsets in the header follow. Only for the layout our encoder produces.
 */
function addToAvif(bytes: Uint8Array, xmp: Uint8Array): Uint8Array {
  const meta = findBox(bytes, 'meta', 0, bytes.length)
  if (!meta) return bytes
  const children = [...boxes(bytes, meta.body + 4, meta.end)]
  const [pitm, iloc, iinf, iref] = ['pitm', 'iloc', 'iinf', 'iref'].map((type) => {
    const child = children.find((box) => box.type === type)
    return child && bytes.slice(child.body, child.end)
  })
  if (!pitm || !iloc || !iinf || [pitm, iloc, iinf, iref].some((part) => part && uint(part, 0, 4) !== 0)) return bytes
  // Each item: id, file, number of pieces, offset, length.
  const ENTRY = 14
  const entries = Array.from({ length: uint(iloc, 6, 2) }, (_, i) => 8 + i * ENTRY)
  const id = Math.max(0, ...entries.map((at) => uint(iloc, at, 2))) + 1
  const isKnown = uint(iloc, 4, 2) === 0x4400 && iloc.length === 8 + entries.length * ENTRY && entries.every((at) => uint(iloc, at + 4, 2) === 1)
  if (!isKnown || id > 0xffff) return bytes

  const box = (type: string, ...parts: Parameters<typeof join>) => {
    const body = join(...parts)
    return join(u32(body.length + 8), type, body)
  }
  const infe = box('infe', [2, 0, 0, 0], u16(id), [0, 0], 'mimeXMP\0', XMP_MIME)
  const newIinf = box('iinf', [0, 0, 0, 0], u16(uint(iinf, 4, 2) + 1), iinf.subarray(6), infe)
  const newIref = box('iref', iref ?? [0, 0, 0, 0], box('cdsc', u16(id), [0, 1], pitm.subarray(4, 6)))
  const headerEnd = meta.end + ENTRY + infe.length + newIref.length - (iref ? iref.length + 8 : 0)
  const moved = headerEnd - meta.end + xmp.length + 8
  for (const at of entries) iloc.set(u32(uint(iloc, at + 6, 4) + moved), at + 6)
  iloc.set(u16(entries.length + 1), 6)
  const changed: Record<string, Uint8Array> = {
    iloc: box('iloc', iloc, u16(id), [0, 0, 0, 1], u32(headerEnd + 8), u32(xmp.length)),
    iinf: iref ? newIinf : join(newIinf, newIref),
    iref: newIref,
  }
  const header = box('meta', [0, 0, 0, 0], ...children.map(({ type, start, end }) => changed[type] ?? bytes.subarray(start, end)))
  return join(bytes.subarray(0, meta.start), header, box('mdat', xmp), bytes.subarray(meta.end))
}

/** The same file with the credits in it. Same bytes when the format has no place for them. */
export function addCredits(bytes: Uint8Array, format: FormatId, credits: Credits): Uint8Array<ArrayBuffer> {
  const same = bytes as Uint8Array<ArrayBuffer>
  const tidied = tidy(credits)
  if (Object.keys(tidied).length === 0) return same
  const xmp = toXmp(tidied)
  switch (format) {
    case 'jpeg': {
      if (uint(bytes, 0, 2) !== 0xffd8) return same
      // Behind the JFIF header, which has to stay first, and our mark, which is only looked for near the start.
      let at = 2
      while (bytes[at] === 0xff && (bytes[at + 1] === 0xe0 || bytes[at + 1] === 0xfe)) at += 2 + uint(bytes, at + 2, 2)
      return join(bytes.subarray(0, at), [0xff, 0xe1], u16(xmp.length + XMP_JPEG.length + 2), XMP_JPEG, xmp, bytes.subarray(at))
    }
    case 'png':
    case 'png-lossy': {
      if (!has(bytes, 12, 'IHDR')) return same
      const afterHeader = 33
      const chunk = join('iTXt', XMP_PNG, [0, 0, 0, 0], xmp)
      return join(bytes.subarray(0, afterHeader), u32(chunk.length - 4), chunk, u32(crc32(chunk)), bytes.subarray(afterHeader))
    }
    case 'webp': {
      if (!has(bytes, 12, 'VP8X')) return same
      // Behind the picture, in front of chunks the format does not know, such as our mark.
      let at = 12
      while (/^(VP8[ LX]|ICCP|ANIM|ANMF|ALPH|EXIF)$/.test(ascii(bytes, at, 4))) {
        const size = uint(bytes, at + 4, 4, true)
        at += 8 + size + (size % 2)
      }
      const padding = xmp.length % 2 ? [0] : []
      const out = join(bytes.subarray(0, at), 'XMP ', u32(xmp.length).reverse(), xmp, padding, bytes.subarray(at))
      out.set(u32(out.length - 8).reverse(), 4)
      out[20] |= 4
      return out
    }
    case 'avif':
      return addToAvif(bytes, xmp) as Uint8Array<ArrayBuffer>
    // Bare JPEG XL has no place for metadata.
    case 'jxl':
      return same
  }
}
