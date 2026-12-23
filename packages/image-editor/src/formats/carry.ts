// SPDX-License-Identifier: Apache-2.0
// The EXIF, XMP and colour profile of the opened file in the file a save writes (docs/spec/
// image-editor.md, What a file holds beside the picture). Loaded by a save of an opened file.
import { concat, pngChunk } from '@gladoffice/platform/png'
import { jpegSegments } from '@gladoffice/ooxml-repair/jpeg'
import { webpChunks } from '@gladoffice/ooxml-repair/webp'
import { zlibSync } from 'fflate'
import { tiffAt } from './ifd'
import { isRgbProfile, tiffPage } from './losses'
import { pngParts, withChunksAfterHead } from './png-info'

interface Parts {
  /** a TIFF block, as every container holds EXIF */
  exif?: Uint8Array | undefined
  xmp?: Uint8Array | undefined
  icc?: Uint8Array | undefined
  /** a TIFF's own tags: tag, field type, bytes */
  tags?: [number, number, Uint8Array][]
}

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
const text = (b: Uint8Array, from: number, to: number) =>
  String.fromCharCode(...b.subarray(from, to))
const viewOf = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
const isPng = (b: Uint8Array) => text(b, 1, 4) === 'PNG'
const isPsd = (b: Uint8Array) => text(b, 0, 4) === '8BPS'

const EXIF = 'Exif\0\0'
const XMP = 'http://ns.adobe.com/xap/1.0/\0'

/** the TIFF tags copied: description, make, model, software, date, artist, XMP, copyright, IPTC */
const TIFF_TAGS = [270, 271, 272, 305, 306, 315, 700, 33432, 33723]
const ICC_TAG = 34675

/** the EXIF block for an upright picture, without its thumbnail (the picture before the edit) */
function uprightExif(block: Uint8Array): Uint8Array | undefined {
  const b = block.slice()
  const head = tiffAt(b, 0)
  const main = head?.tiff.ifd(head.first)
  if (!head || !main) return undefined
  const { tiff, first } = head
  const orientation = main.entries.get(0x112)
  if (orientation) viewOf(b).setUint16(orientation.at, 1, tiff.le)
  const thumbnail = main.next ? tiff.ifd(main.next) : null
  // the offset and the length of the thumbnail: a JPEG's, or an uncompressed one's strips
  for (const [offsets, lengths] of [
    [0x201, 0x202],
    [0x111, 0x117],
  ] as const) {
    const sizes = tiff.nums(thumbnail?.entries.get(lengths))
    for (const [i, at] of tiff.nums(thumbnail?.entries.get(offsets)).entries())
      b.fill(0, at, at + (sizes[i] ?? 0))
  }
  const next = first + 2 + tiff.u16(first) * 12
  b.fill(0, next, next + 4)
  return b
}

/** the XMP packet for an upright picture, without thumbnails and the pointer to an extended part */
function uprightXmp(packet: Uint8Array): Uint8Array {
  const xml = new TextDecoder().decode(packet)
  const out = xml
    .replace(/(tiff:Orientation(?:=["']|>))\d/g, (_, name: string) => `${name}1`)
    .replace(/<(xmp|xap):Thumbnails>[\s\S]*?<\/\1:Thumbnails>/g, '')
    .replace(/\s+xmpNote:HasExtendedXMP="[^"]*"/g, '')
  return out === xml ? packet : new TextEncoder().encode(out)
}

function psdProfile(b: Uint8Array): Uint8Array | undefined {
  const view = viewOf(b)
  let at = 30 + view.getUint32(26)
  const end = at + 4 + view.getUint32(at)
  for (at += 4; at + 12 <= end;) {
    const id = view.getUint16(at + 4)
    // the name is a Pascal string padded to an even length
    const size = at + 6 + ((b[at + 6]! + 2) & ~1)
    const length = view.getUint32(size)
    if (id === 1039) return b.subarray(size + 4, size + 4 + length)
    at = size + 4 + length + (length & 1)
  }
  return undefined
}

function partsOf(b: Uint8Array, raw: boolean): Parts {
  if (isPng(b)) {
    const { icc, ...parts } = pngParts(b)
    return raw ? { ...parts, icc } : parts
  }
  if (isPsd(b)) return { icc: psdProfile(b) }
  const segments = jpegSegments(b)?.list.filter((s) => s.marker === 0xe1)
  if (segments) {
    const body = (id: string) => {
      const s = segments.find((x) => text(b, x.start + 4, x.start + 4 + id.length) === id)
      return s && b.subarray(s.start + 4 + id.length, s.end)
    }
    return { exif: body(EXIF), xmp: body(XMP) }
  }
  const chunks = webpChunks(b)?.list
  if (chunks) {
    const body = (type: string) => {
      const c = chunks.find((x) => x.type === type)
      return c && b.subarray(c.start + 8, c.start + 8 + viewOf(b).getUint32(c.start + 4, true))
    }
    const exif = body('EXIF')
    // some writers keep JPEG's prefix
    return { exif: exif && text(exif, 0, 6) === EXIF ? exif.subarray(6) : exif, xmp: body('XMP ') }
  }
  const read = tiffPage(b)
  if (!read) return {}
  const value = (tag: number) => {
    const e = read.page.get(tag)
    // LONG is how some writers store IPTC's bytes
    return e && b.subarray(e.at, e.at + e.count * (e.type === 4 ? 4 : 1))
  }
  return {
    icc: value(ICC_TAG),
    xmp: value(700),
    tags: TIFF_TAGS.flatMap((tag) => {
      const e = read.page.get(tag)
      if (!e || ![1, 2, 4, 7].includes(e.type)) return []
      const bytes = value(tag)!
      return [[tag, e.type === 4 ? 7 : e.type, tag === 700 ? uprightXmp(bytes) : bytes]]
    }),
  }
}

function jpegWith(b: Uint8Array, { exif, xmp, icc }: Parts): Uint8Array {
  const list = jpegSegments(b)?.list
  if (!list) return b
  // a segment holds at most 65,533 bytes; a longer EXIF or XMP does not fit a JPEG
  const segment = (marker: number, ...body: Uint8Array[]) => {
    const length = body.reduce((n, p) => n + p.length, 2)
    return length > 0xffff
      ? new Uint8Array()
      : concat([[0xff, marker, length >> 8, length & 255], ...body])
  }
  const piece = 65_000
  const count = Math.ceil((icc?.length ?? 0) / piece)
  // after JFIF's APP0, which readers want first
  const at = list[0]?.marker === 0xe0 ? list[0].end : 2
  return concat([
    b.subarray(0, at),
    ...(exif ? [segment(0xe1, ascii(EXIF), exif)] : []),
    ...(xmp ? [segment(0xe1, ascii(XMP), xmp)] : []),
    ...Array.from({ length: count }, (_, i) =>
      segment(
        0xe2,
        ascii('ICC_PROFILE\0'),
        Uint8Array.of(i + 1, count),
        icc!.subarray(i * piece, (i + 1) * piece),
      ),
    ),
    b.subarray(at),
  ])
}

function webpWith(b: Uint8Array, { exif, xmp, icc }: Parts): Uint8Array {
  const list = webpChunks(b)?.list
  const image = list?.find((c) => c.type !== 'VP8X')
  if (!list || !image) return b
  const chunk = (type: string, data: Uint8Array) => {
    const head = new Uint8Array(8)
    head.set(ascii(type))
    viewOf(head).setUint32(4, data.length, true)
    return concat([head, data, data.length & 1 ? [0] : []])
  }
  const extended = list.find((c) => c.type === 'VP8X')
  const header = new Uint8Array(10)
  if (extended) header.set(b.subarray(extended.start + 8, extended.start + 18))
  else {
    // the size of a simple file: 14 bits a side, less one in the lossless header
    const view = viewOf(b)
    const data = image.start + 8
    const lossless = image.type === 'VP8L'
    const bits = lossless ? view.getUint32(data + 1, true) : 0
    const w = lossless ? bits & 0x3fff : (view.getUint16(data + 6, true) & 0x3fff) - 1
    const h = lossless ? (bits >> 14) & 0x3fff : (view.getUint16(data + 8, true) & 0x3fff) - 1
    header.set([lossless && (bits >> 28) & 1 ? 0x10 : 0, 0, 0, 0])
    header.set([w & 255, w >> 8, 0, h & 255, h >> 8, 0], 4)
  }
  header[0] = header[0]! | (icc ? 0x20 : 0) | (exif ? 0x08 : 0) | (xmp ? 0x04 : 0)
  const body = concat([
    ascii('WEBP'),
    chunk('VP8X', header),
    ...(icc ? [chunk('ICCP', icc)] : []),
    ...list.filter((c) => c !== extended).map((c) => b.subarray(c.start, c.end)),
    ...(exif ? [chunk('EXIF', exif)] : []),
    ...(xmp ? [chunk('XMP ', xmp)] : []),
  ])
  return chunk('RIFF', body)
}

/** our own one-page TIFF with more tags: their values and a new directory after its end */
function tiffWith(b: Uint8Array, tags: [number, number, Uint8Array][]): Uint8Array {
  const { tiff, first } = tiffAt(b, 0)!
  const entries = new Map<number, Uint8Array>()
  for (let i = 0, at = first + 2; i < tiff.u16(first); i++, at += 12)
    entries.set(tiff.u16(at), b.slice(at, at + 12))
  const parts: Uint8Array[] = [b, new Uint8Array(b.length & 1)]
  let end = b.length + (b.length & 1)
  for (const [tag, type, value] of tags) {
    const entry = new Uint8Array(12)
    const view = viewOf(entry)
    view.setUint16(0, tag, tiff.le)
    view.setUint16(2, type, tiff.le)
    view.setUint32(4, value.length, tiff.le)
    if (value.length <= 4) entry.set(value, 8)
    else {
      view.setUint32(8, end, tiff.le)
      parts.push(value, new Uint8Array(value.length & 1))
      end += value.length + (value.length & 1)
    }
    entries.set(tag, entry)
  }
  const count = new Uint8Array(2)
  viewOf(count).setUint16(0, entries.size, tiff.le)
  const sorted = [...entries].sort((x, y) => x[0] - y[0]).map(([, entry]) => entry)
  const out = concat([...parts, count, ...sorted, new Uint8Array(4)])
  viewOf(out).setUint32(4, end, tiff.le)
  return out
}

/** our own PSD with an ICC profile, the first of its image resources */
function psdWith(b: Uint8Array, icc: Uint8Array): Uint8Array {
  const at = 30 + viewOf(b).getUint32(26)
  const block = new Uint8Array(12 + icc.length + (icc.length & 1))
  block.set(ascii('8BIM'))
  viewOf(block).setUint16(4, 1039)
  viewOf(block).setUint32(8, icc.length)
  block.set(icc, 12)
  const out = concat([b.subarray(0, at + 4), block, b.subarray(at + 4)])
  viewOf(out).setUint32(at, viewOf(b).getUint32(at) + block.length)
  return out
}

/**
 * `bytes`, a file just encoded, with what `source`, the file the picture was opened from,
 * holds beside it: EXIF and XMP for an upright picture, and an RGB profile where the samples
 * are still the source's (`raw`: a PNG's too, as the command line reads it). The bytes
 * themselves when there is nothing to carry, the format has no room for it, or the source's
 * parts are damaged: a picture that opened always saves.
 */
export function carried(bytes: Uint8Array, source: Uint8Array, raw = false): Uint8Array {
  try {
    return withParts(bytes, partsOf(source, raw), isPng(source))
  } catch (error) {
    if (error instanceof RangeError) return bytes
    throw error
  }
}

function withParts(bytes: Uint8Array, parts: Parts, fromPng: boolean): Uint8Array {
  const icc = parts.icc && isRgbProfile(parts.icc) ? parts.icc : undefined
  if (tiffAt(bytes, 0)) {
    const tags = parts.tags ?? []
    if (icc) tags.push([ICC_TAG, 7, icc])
    return tags.length ? tiffWith(bytes, tags) : bytes
  }
  if (isPsd(bytes)) return icc ? psdWith(bytes, icc) : bytes
  const exif = parts.exif && uprightExif(parts.exif)
  const xmp = parts.xmp && uprightXmp(parts.xmp)
  if (!exif && !xmp && !icc) return bytes
  if (!isPng(bytes))
    return webpChunks(bytes)
      ? webpWith(bytes, { exif, xmp, icc })
      : jpegWith(bytes, { exif, xmp, icc })
  return withChunksAfterHead(bytes, [
    ...(icc ? [pngChunk('iCCP', concat([ascii('ICC\0\0'), zlibSync(icc)]))] : []),
    ...(exif ? [pngChunk('eXIf', exif)] : []),
    // a PNG's own text chunks are carried whole already (withPngInfo)
    ...(xmp && !fromPng
      ? [pngChunk('iTXt', concat([ascii('XML:com.adobe.xmp\0\0\0\0\0'), xmp]))]
      : []),
  ])
}
