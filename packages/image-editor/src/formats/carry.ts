// SPDX-License-Identifier: Apache-2.0
// The EXIF, XMP and colour profile of the opened file in the file a save writes (docs/spec/
// image-editor.md, What a file holds beside the picture). Loaded by a save of an opened file.
import { toBase64 } from '@gladoffice/platform/base64'
import { concat, pngChunk } from '@gladoffice/platform/png'
import { isGladimagePackage } from '@gladoffice/platform/zip-head'
import type { LayerData, SaveType } from '../codec'
import { jpegSegments } from '@gladoffice/ooxml-repair/jpeg'
import { webpChunks } from '@gladoffice/ooxml-repair/webp'
import { zlibSync } from 'fflate'
import { latin1 as text, tiffAt, viewOf } from './ifd'
import type { SaveOptions } from './save-options'
import { ICC_ID, isRgbProfile, jpegParts, tiffPage, XMP_ID } from './losses'
import { gladImageProfile, withKept } from './gladimage'
import { dropKeywords, iptcWithout, withoutPeople } from './people'
import { pngParts, withChunksAfterHead, withPngChunks } from './png-info'

/** a TIFF tag: its number, its field type and its bytes, or its numbers (SHORT and RATIONAL) */
type Tag = [number, number, Uint8Array | number[]]

interface Parts {
  /** a TIFF block, as every container holds EXIF */
  exif?: Uint8Array | undefined
  xmp?: Uint8Array | undefined
  iptc?: Uint8Array | undefined
  icc?: Uint8Array | undefined
  /** the browser converted the samples to sRGB from the file's profile */
  converted?: boolean
  /** dots to a unit as the file has them: a PNG's pHYs, or the unit and dots of a JPEG's JFIF */
  density?: Uint8Array | undefined
  /** a TIFF's own tags */
  tags?: Tag[]
  /** a PSD's settings of the whole document */
  settings?: [number, Uint8Array][]
}

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
const isPng = (b: Uint8Array) => text(b, 1, 4) === 'PNG'
const isPsd = (b: Uint8Array) => text(b, 0, 4) === '8BPS'

const EXIF = 'Exif\0\0'
const PHOTOSHOP = 'Photoshop 3.0\0'

/** the TIFF tags copied: description, make, model, software, date, artist, copyright */
const TIFF_TAGS = [270, 271, 272, 305, 306, 315, 33432]
/** and its resolution: across, down and the unit */
const TIFF_SIZES = [282, 283, 296]
const swapsAxes = (orientation: number) => orientation >= 5 && orientation <= 8
const [XMP_TAG, IPTC_TAG, ICC_TAG] = [700, 33723, 34675]

/** Photoshop's image resources, in a PSD and in a JPEG's APP13 */
const [IPTC, ICC, PSD_EXIF, PSD_XMP] = [1028, 1039, 1058, 1060]
/** the grid and guides; a PSD's settings: its resolution, light angle and altitude, and pixel shape */
const GRID = 1032
const PSD_SETTINGS = [1005, 1037, 1049, 1064, GRID]
/** the guides again with their colours, and their ids */
const PSD_GUIDES = [1092, 1097]

/** where the subject is in the picture, in its pixels: EXIF's SubjectArea and SubjectLocation */
const SUBJECT = [0x9214, 0xa214]

/** the EXIF's orientation, 1 for none */
function orientationOf(block: Uint8Array | undefined): number {
  const head = block && tiffAt(block, 0)
  return head?.tiff.nums(head.tiff.ifd(head.first)?.entries.get(0x112))[0] ?? 1
}

/**
 * the EXIF block for an upright picture, without its thumbnail (the picture before the edit);
 * `converted` samples are sRGB, whatever the camera wrote; a `moved` picture has its subject
 * elsewhere; no keyword names one of `gone`
 */
function uprightExif(
  block: Uint8Array,
  converted: boolean,
  moved: boolean,
  gone: ReadonlySet<string>,
): Uint8Array | undefined {
  const b = block.slice()
  const head = tiffAt(b, 0)
  const main = head?.tiff.ifd(head.first)
  if (!head || !main) return undefined
  const { tiff, first } = head
  const orientation = main.entries.get(0x112)
  if (orientation && swapsAxes(tiff.u16(orientation.at))) {
    const x = main.entries.get(282)
    const y = main.entries.get(283)
    if (x?.type === 5 && y?.type === 5) {
      const horizontal = b.slice(x.at, x.at + 8)
      b.copyWithin(x.at, y.at, y.at + 8)
      b.set(horizontal, y.at)
    }
  }
  if (orientation) viewOf(b).setUint16(orientation.at, 1, tiff.le)
  const keywords = main.entries.get(0x9c9e)
  if (keywords) dropKeywords(b.subarray(keywords.at, keywords.at + keywords.count), gone)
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
  const at = tiff.nums(main.entries.get(0x8769))[0]
  if (moved && at && tiff.ifd(at))
    for (const tag of SUBJECT) {
      const end = at + 2 + tiff.u16(at) * 12
      let entry = at + 2
      while (entry < end && tiff.u16(entry) !== tag) entry += 12
      if (entry === end) continue
      // the later entries and the next directory's offset move up
      b.copyWithin(entry, entry + 12, end + 4)
      viewOf(b).setUint16(at, tiff.u16(at) - 1, tiff.le)
    }
  if (!converted) return b
  const sub = (entries: typeof main.entries | undefined, tag: number) => {
    const at = tiff.nums(entries?.get(tag))[0]
    return at ? tiff.ifd(at)?.entries : undefined
  }
  const exif = sub(main.entries, 0x8769)
  const space = exif?.get(0xa001)
  if (space) viewOf(b).setUint16(space.at, 1, tiff.le)
  // the interoperability index: R03 is Adobe RGB, R98 sRGB
  const index = sub(exif, 0xa005)?.get(1)
  if (index && tiff.text(index) === 'R03') b.set(ascii('R98'), index.at)
  return b
}

/**
 * the XMP packet for an upright picture, without what the saved file has not: thumbnails, an
 * extended part, a motion photo's video, a gain map, and our own PSD's texts and paper (psd-text.ts);
 * nor what repeats the picture's layers, which an edit may have taken out: the words of Photoshop's
 * type layers, its log of the edits, the files and documents placed in it
 */
const uprightXmp = (xml: string): string =>
  xml
    .replace(/(tiff:Orientation(?:=["']|>))\d/g, (_, name: string) => `${name}1`)
    .replace(
      /<((?:xmp|xap):(?:Thumbnails|PageInfo)|(?:xmp|xap)MM:(?:Ingredients|Manifest|Pantry)|photoshop:(?:TextLayers|DocumentAncestors|History)|Container:Directory)\b[^>]*>[\s\S]*?<\/\1>/g,
      '',
    )
    .replace(/<((?:hdrgm|gladoffice):\w+|\w+:(?:MotionPhoto|MicroVideo)\w*)>[^<]*<\/\1>/g, '')
    .replace(
      /\s+(?:xmpNote:HasExtendedXMP|photoshop:History|hdrgm:\w+|\w+:(?:MotionPhoto|MicroVideo)\w*)=(["'])[\s\S]*?\1/g,
      '',
    )
    .replace(/<rdf:Description rdf:about="" xmlns:gladoffice="[^"]*"><\/rdf:Description>/g, '')

/** the image resources in `b` from `at` to `end`: the data of each by its number */
function resourcesIn(b: Uint8Array, at: number, end: number): Map<number, Uint8Array> {
  const view = viewOf(b)
  const out = new Map<number, Uint8Array>()
  while (at + 12 <= end) {
    // the name is a Pascal string padded to an even length
    const size = at + 6 + ((b[at + 6]! + 2) & ~1)
    const length = view.getUint32(size)
    out.set(view.getUint16(at + 4), b.subarray(size + 4, size + 4 + length))
    at = size + 4 + length + (length & 1)
  }
  return out
}

function resource(id: number, data: Uint8Array): Uint8Array {
  const block = new Uint8Array(12 + data.length + (data.length & 1))
  block.set(ascii('8BIM'))
  viewOf(block).setUint16(4, id)
  viewOf(block).setUint32(8, data.length)
  block.set(data, 12)
  return block
}

/** where a PSD's image resources are, and what they are */
function psdResources(b: Uint8Array) {
  const start = 34 + viewOf(b).getUint32(26)
  const end = start + viewOf(b).getUint32(start - 4)
  return { start, end, all: resourcesIn(b, start, end) }
}

/** `placed`: the picture lies where it did in the file, so a PSD's guides do too */
function partsOf(b: Uint8Array, raw: boolean, placed: boolean): Parts {
  if (isPng(b)) {
    const { icc, ...parts } = pngParts(b)
    return raw ? { ...parts, icc } : { ...parts, converted: !!icc }
  }
  if (isGladimagePackage(b)) return { icc: gladImageProfile(b) }
  if (isPsd(b)) {
    const { all } = psdResources(b)
    const ids = [...PSD_SETTINGS, ...(placed ? PSD_GUIDES : [])]
    return {
      exif: all.get(PSD_EXIF),
      xmp: all.get(PSD_XMP),
      iptc: all.get(IPTC),
      icc: all.get(ICC),
      settings: ids.flatMap((id): [number, Uint8Array][] => {
        const data = all.get(id)
        const guideless = id === GRID && !placed
        return data
          ? [[id, guideless ? concat([data.subarray(0, 12), new Uint8Array(4)]) : data]]
          : []
      }),
    }
  }
  if (jpegSegments(b)) {
    const bodies = (marker: number, id: string) =>
      jpegParts(b, marker, id).map((s) => b.subarray(s.start + 4 + id.length, s.end))
    // resources longer than one segment go on in the next
    const photoshop = concat(bodies(0xed, PHOTOSHOP))
    return {
      exif: bodies(0xe1, EXIF)[0],
      xmp: bodies(0xe1, XMP_ID)[0],
      iptc: resourcesIn(photoshop, 0, photoshop.length).get(IPTC),
      converted: jpegParts(b, 0xe2, ICC_ID).length > 0,
      density: text(b, 6, 10) === 'JFIF' ? b.subarray(13, 18) : undefined,
    }
  }
  const chunks = webpChunks(b)?.list
  if (chunks) {
    const body = (type: string) => {
      const c = chunks.find((x) => x.type === type)
      return c && b.subarray(c.start + 8, c.start + 8 + viewOf(b).getUint32(c.start + 4, true))
    }
    const exif = body('EXIF')
    // some writers keep JPEG's prefix
    return {
      exif: exif && text(exif, 0, 6) === EXIF ? exif.subarray(6) : exif,
      xmp: body('XMP '),
      converted: !!body('ICCP'),
    }
  }
  const read = tiffPage(b)
  if (!read) return {}
  const swap = swapsAxes(read.tiff.nums(read.page.get(274))[0] ?? 1)
  const value = (tag: number) => {
    const e = read.page.get(tag)
    // LONG is how some writers store IPTC's bytes
    return e && b.subarray(e.at, e.at + e.count * (e.type === 4 ? 4 : 1))
  }
  return {
    icc: value(ICC_TAG),
    xmp: value(XMP_TAG),
    iptc: value(IPTC_TAG),
    tags: [
      ...TIFF_TAGS.flatMap((tag): Tag[] => {
        const e = read.page.get(tag)
        return e?.type === 2 ? [[tag, 2, value(tag)!]] : []
      }),
      ...TIFF_SIZES.flatMap((tag): Tag[] => {
        const source = swap && tag !== 296 ? (tag === 282 ? 283 : 282) : tag
        const e = read.page.get(source)
        if (e?.type === 5) return [[tag, 5, [read.tiff.u32(e.at), read.tiff.u32(e.at + 4)]]]
        return e?.type === 3 ? [[tag, 3, [read.tiff.u16(e.at)]]] : []
      }),
    ],
  }
}

function jpegWith(b: Uint8Array, { exif, xmp, iptc, icc, density }: Parts): Uint8Array {
  const list = jpegSegments(b)?.list
  if (!list) return b
  if (density?.length === 5 && text(b, 6, 10) === 'JFIF') b.set(density, 13)
  // a segment holds at most 65,533 bytes; a longer EXIF, XMP or IPTC does not fit a JPEG
  const segment = (marker: number, ...body: Uint8Array[]) => {
    const length = body.reduce((n, p) => n + p.length, 2)
    return length > 0xffff
      ? new Uint8Array()
      : concat([[0xff, marker, length >> 8, length & 255], ...body])
  }
  const piece = 65_000
  const count = Math.ceil((icc?.length ?? 0) / piece)
  // after JFIF's APP0, which readers want first
  let at = list[0]?.marker === 0xe0 ? list[0].end : 2
  const out = [
    b.subarray(0, at),
    ...(exif ? [segment(0xe1, ascii(EXIF), exif)] : []),
    ...(xmp ? [segment(0xe1, ascii(XMP_ID), xmp)] : []),
    ...(iptc ? [segment(0xed, ascii(PHOTOSHOP), resource(IPTC, iptc))] : []),
    ...Array.from({ length: count }, (_, i) =>
      segment(
        0xe2,
        ascii(ICC_ID),
        Uint8Array.of(i + 1, count),
        icc!.subarray(i * piece, (i + 1) * piece),
      ),
    ),
  ]
  // Chromium's and Safari's canvases write an sRGB profile of their own (a WebP's too)
  for (const own of icc ? jpegParts(b, 0xe2, ICC_ID) : []) {
    out.push(b.subarray(at, own.start))
    at = own.end
  }
  return concat([...out, b.subarray(at)])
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
    ...list
      .filter((c) => c !== extended && !(icc && c.type === 'ICCP'))
      .map((c) => b.subarray(c.start, c.end)),
    ...(exif ? [chunk('EXIF', exif)] : []),
    ...(xmp ? [chunk('XMP ', xmp)] : []),
  ])
  return chunk('RIFF', body)
}

/** our own one-page TIFF with more tags: their values and a new directory after its end */
function tiffWith(b: Uint8Array, tags: Tag[]): Uint8Array {
  const { tiff, first } = tiffAt(b, 0)!
  const entries = new Map<number, Uint8Array>()
  for (let i = 0, at = first + 2; i < tiff.u16(first); i++, at += 12)
    entries.set(tiff.u16(at), b.slice(at, at + 12))
  const parts: Uint8Array[] = [b, new Uint8Array(b.length & 1)]
  let end = b.length + (b.length & 1)
  for (const [tag, type, given] of tags) {
    const entry = new Uint8Array(12)
    const view = viewOf(entry)
    view.setUint16(0, tag, tiff.le)
    view.setUint16(2, type, tiff.le)
    let value: Uint8Array
    if (given instanceof Uint8Array) value = given
    else {
      value = new Uint8Array(given.length * (type === 5 ? 4 : 2))
      const numbers = viewOf(value)
      given.forEach((n, i) =>
        type === 5 ? numbers.setUint32(i * 4, n, tiff.le) : numbers.setUint16(i * 2, n, tiff.le),
      )
    }
    // one number is one SHORT, or one RATIONAL of two
    view.setUint32(4, value === given ? value.length : 1, tiff.le)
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

/** our own PSD with the parts among its image resources; its own XMP (psd-text.ts) goes into the carried */
function psdWith(b: Uint8Array, { exif, xmp, iptc, icc, settings = [] }: Parts): Uint8Array {
  const { start, end, all } = psdResources(b)
  const own = all.get(PSD_XMP)
  const [ours] =
    /<rdf:Description[\s\S]*<\/rdf:Description>/.exec(own ? new TextDecoder().decode(own) : '') ??
    []
  let packet = xmp ?? own
  if (xmp && ours) {
    const xml = new TextDecoder().decode(xmp)
    const joined = xml.replace(/<rdf:RDF\b[^>]*>/, (open) => open + ours)
    packet = joined === xml ? own : new TextEncoder().encode(joined)
  }
  for (const [id, data] of [
    ...settings,
    [IPTC, iptc],
    [ICC, icc],
    [PSD_EXIF, exif],
    [PSD_XMP, packet],
  ] as const)
    if (data) all.set(id, data)
  return withResources(b, { start, end, all })
}

function withResources(b: Uint8Array, { start, end, all }: ReturnType<typeof psdResources>) {
  const blocks = concat([...all].map(([id, data]) => resource(id, data)))
  const out = concat([b.subarray(0, start), blocks, b.subarray(end)])
  viewOf(out).setUint32(start - 4, blocks.length)
  return out
}

/** the resource a recovery copy keeps its file's parts in: Photoshop leaves 4000 to 4999 to plug-ins */
const [OWN, OWN_ID] = [4719, 'GladOffice\0']

/** what a recovery copy keeps beside its PSD (codec.ts, recoveryBytes) */
export interface OwnParts<Mask = string> {
  /** the parts of the picture's own file, as one pixel saved in its format */
  file: Uint8Array
  /** the save options chosen for that format */
  chosen: [SaveType, SaveOptions][]
  /** PSD has no frame timing and rounds opacity to a byte */
  timing: { [K in 'delay' | 'anim' | 'opacity']?: LayerData[K] | undefined }[]
  /** the names of the adjustment layers PSD has none of, which are pixels in the copy */
  flattened?: string[]
  adjustments?: {
    index: number
    adjustment: NonNullable<LayerData['adjustment']>
    mask?: Mask | undefined
  }[]
}

/** a recovery copy: the PSD `b` with `own` */
export function withOwnParts(
  b: Uint8Array,
  { file, ...rest }: OwnParts<Uint8ClampedArray>,
): Uint8Array {
  const resources = psdResources(b)
  const adjustments = rest.adjustments?.map(({ mask, ...entry }) => {
    // PSD folds clipping alpha and colour into a single grey byte (psdMask).
    if (mask)
      for (let i = 0; i < mask.length; i += 4) {
        if (mask[i + 3] !== 255 || mask[i] !== mask[i + 1] || mask[i] !== mask[i + 2])
          return {
            ...entry,
            mask: toBase64(zlibSync(new Uint8Array(mask.buffer, mask.byteOffset, mask.byteLength))),
          }
      }
    return entry
  })
  const told = new TextEncoder().encode(`${JSON.stringify({ ...rest, adjustments })}\0`)
  resources.all.set(OWN, concat([ascii(OWN_ID), told, file]))
  return withResources(b, resources)
}

/** what `withOwnParts` put into a PSD; none in any other PSD, or a damaged one */
export function ownParts(b: Uint8Array): OwnParts | undefined {
  try {
    const data = psdResources(b).all.get(OWN)
    if (!data || text(data, 0, OWN_ID.length) !== OWN_ID) return undefined
    const end = data.indexOf(0, OWN_ID.length)
    const rest = JSON.parse(new TextDecoder().decode(data.subarray(OWN_ID.length, end))) as OwnParts
    return { ...rest, file: data.slice(end + 1) }
  } catch (error) {
    if (error instanceof RangeError || error instanceof SyntaxError) return undefined
    throw error
  }
}

/**
 * `bytes`, a file just encoded, with what `source`, the file the picture was opened from,
 * holds beside it: EXIF, XMP and IPTC for an upright picture, and an RGB profile where the samples
 * are still the source's (`raw`: a PNG's too, as the command line reads it). The bytes
 * themselves when there is nothing to carry, the format has no room for it, or the source's
 * parts are damaged: a picture that opened always saves. `moved`: `PictureDoc.moved`.
 */
export function carried(
  bytes: Uint8Array,
  source: Uint8Array,
  raw = false,
  moved = false,
): Uint8Array {
  try {
    // a PSD's height and width
    const placed = !moved && text(bytes, 14, 22) === text(source, 14, 22)
    return withParts(bytes, partsOf(source, raw, placed), source, moved)
  } catch (error) {
    if (error instanceof RangeError) return bytes
    throw error
  }
}

function withParts(
  bytes: Uint8Array,
  parts: Parts,
  source: Uint8Array,
  moved: boolean,
): Uint8Array {
  const icc = parts.icc && isRgbProfile(parts.icc) ? parts.icc : undefined
  const packet = new TextDecoder().decode(parts.xmp)
  // one of the people marked in it may be cut out
  const { xml, names } = moved ? withoutPeople(packet) : { xml: packet, names: new Set<string>() }
  const orientation = orientationOf(parts.exif)
  const turned = moved || orientation > 1
  const upright = uprightXmp(
    turned ? xml.replace(/<(exif:Subject(?:Area|Location))>[\s\S]*?<\/\1>/g, '') : xml,
  )
  const xmp = upright === packet ? parts.xmp : new TextEncoder().encode(upright)
  const exif = parts.exif && uprightExif(parts.exif, !!parts.converted, turned, names)
  const iptc = parts.iptc && iptcWithout(parts.iptc, names)
  const { settings, density, tags = [] } = parts
  if (tiffAt(bytes, 0)) {
    if (xmp) tags.push([XMP_TAG, 1, xmp])
    if (iptc) tags.push([IPTC_TAG, 7, iptc])
    if (icc) tags.push([ICC_TAG, 7, icc])
    return tags.length ? tiffWith(bytes, tags) : bytes
  }
  if (isGladimagePackage(bytes)) return withKept(bytes, source, icc)
  if (isPsd(bytes))
    return exif || xmp || iptc || icc || settings?.length
      ? psdWith(bytes, { exif, xmp, iptc, icc, settings: settings ?? [] })
      : bytes
  if (!isPng(bytes)) {
    if (!webpChunks(bytes)) {
      const dots =
        density?.length === 5 && swapsAxes(orientation)
          ? concat([density.subarray(0, 1), density.subarray(3), density.subarray(1, 3)])
          : density
      return jpegWith(bytes, { exif, xmp, iptc, icc, density: dots })
    }
    return exif || xmp || icc ? webpWith(bytes, { exif, xmp, icc }) : bytes
  }
  let dots = density?.length === 9 && density
  if (dots && swapsAxes(orientation))
    dots = concat([dots.subarray(4, 8), dots.subarray(0, 4), dots.subarray(8)])
  if (!exif && !xmp && !icc && !dots) return bytes
  // an encoder's own sRGB chunk would contradict the profile
  const plain = icc ? withPngChunks(bytes, new Uint8Array(), new Set(['sRGB'])) : bytes
  return withChunksAfterHead(plain, [
    ...(icc ? [pngChunk('iCCP', concat([ascii('ICC\0\0'), zlibSync(icc)]))] : []),
    ...(dots ? [pngChunk('pHYs', dots)] : []),
    ...(exif ? [pngChunk('eXIf', exif)] : []),
    ...(xmp ? [pngChunk('iTXt', concat([ascii('XML:com.adobe.xmp\0\0\0\0\0'), xmp]))] : []),
  ])
}
