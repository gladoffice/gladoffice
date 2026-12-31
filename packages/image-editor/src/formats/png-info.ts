// SPDX-License-Identifier: Apache-2.0
// A picture's Info in a PNG (docs/spec/image-editor.md, Formats › Info): written as iTXt
// chunks right after IHDR, read back from tEXt, zTXt and iTXt. Loaded on use in the formats
// worker (a PNG save of a picture with Info or opened from a file, a PNG open that has text
// chunks or a profile).
import { strFromU8, Unzlib } from 'fflate'
import { concat, crc32, pngChunk } from '@gladoffice/platform/png'
import {
  cleanMetadata,
  joinList,
  readMetadata,
  rightsIn,
  splitNames,
} from '@gladoffice/gladformat/metadata'
import type { ImageInfo } from '../agent/info'
import { isPaperId, type PaperId } from '../brush/ids'
import { isRgbProfile, lossesOf, profileLoss, type Loss } from './losses'

/** the PNG keywords and their text, in the order written */
function keywordsOf(info: ImageInfo): [string, string][] {
  const out: [string, string | undefined][] = [
    ['Title', info.title],
    ['Author', info.authors?.length ? joinList(info.authors.map((a) => a.name)) : undefined],
    ['Description', info.description],
    ['Copyright', info.license ?? info.licenseText],
    ['Source', info.source],
  ]
  return out.filter((e): e is [string, string] => !!e[1])
}

const utf8 = new TextEncoder()
const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
// not TextDecoder('latin1'): WHATWG maps that label to windows-1252 (0x80-0x9F become € …)
const fromLatin1 = (b: Uint8Array) => strFromU8(b, true)

/** the keywords the Info is written under; their text chunks are the picture's Info */
const INFO_KEYWORDS = new Set(['Title', 'Author', 'Description', 'Copyright', 'Source'])

const isPng = (b: Uint8Array) =>
  b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47

interface Chunk {
  type: string
  data: Uint8Array
  /** the chunk's bytes, length to CRC */
  start: number
  end: number
}

/** the PNG's chunks, in order, up to IEND */
function chunksOf(b: Uint8Array): Chunk[] {
  if (!isPng(b)) return []
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const out: Chunk[] = []
  for (let at = 8; at + 12 <= b.length;) {
    const length = view.getUint32(at)
    const type = String.fromCharCode(b[at + 4]!, b[at + 5]!, b[at + 6]!, b[at + 7]!)
    const end = Math.min(b.length, at + 12 + length)
    out.push({ type, data: b.subarray(at + 8, Math.max(at + 8, end - 4)), start: at, end })
    at = end
    if (type === 'IEND') break
  }
  return out
}

/**
 * Every byte from the signature to IEND is a whole chunk (its declared length inside the
 * file, a four-letter type), IEND is empty and nothing follows it: a short chunk, a missing
 * IEND, bytes inside IEND or trailing bytes are damage the scanner would otherwise skip over.
 */
function wellFormed(b: Uint8Array): boolean {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  for (let at = 8; at + 12 <= b.length;) {
    const end = at + 12 + view.getUint32(at)
    if (end > b.length) return false
    for (let i = 4; i < 8; i++) {
      const c = b[at + i]! | 0x20
      if (c < 0x61 || c > 0x7a) return false
    }
    if (b[at + 4] === 0x49 && b[at + 5] === 0x45 && b[at + 6] === 0x4e && b[at + 7] === 0x44)
      return end === b.length && view.getUint32(at) === 0
    at = end
  }
  return false
}

const TEXT_CHUNKS = new Set(['tEXt', 'zTXt', 'iTXt'])

const isXmp = (c: Chunk) => c.type === 'iTXt' && keywordOf(c) === 'XML:com.adobe.xmp'

/** ImageMagick's way to hold the XMP, the EXIF and the IPTC: a text chunk of hexadecimal digits */
const isRawProfile = (c: Chunk) =>
  c.type !== 'iTXt' && /^Raw profile type (?:xmp|exif|APP1|iptc|8bim)$/.test(keywordOf(c) ?? '')

/**
 * the chunk holds the XMP or the EXIF, which only `carried` (carry.ts) writes, without what an edit
 * took out; once the picture was cropped or turned (`moved`), also one that is not read here, as it
 * may name the people in it
 */
const isCarried = (c: Chunk, moved: boolean) =>
  isXmp(c) || (isRawProfile(c) && (moved || !!rawProfile(c)))

/** the chunk is whole: its declared length inside the file and its CRC right */
function whole(b: Uint8Array, c: Chunk): boolean {
  const length = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(c.start)
  if (c.end - c.start !== length + 12) return false
  const crc = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(c.end - 4)
  return crc32(b.subarray(c.start + 4, c.end - 4)) === crc
}

/** the chunks that say how a PNG's samples map to colour */
export const PNG_COLOUR_CHUNKS: ReadonlySet<string> = new Set(['gAMA', 'cHRM', 'sRGB', 'iCCP'])

/**
 * `png`, a new encode of `source`'s samples, with `source`'s whole chunks of `types` byte for
 * byte right after IHDR (where PNG wants them, before PLTE and IDAT), in place of its own.
 */
export function withPngChunks(
  png: Uint8Array,
  source: Uint8Array,
  types: ReadonlySet<string>,
): Uint8Array {
  const carried = chunksOf(source).filter((c) => types.has(c.type) && whole(source, c))
  const chunks = chunksOf(png)
  const head = chunks[0]?.end ?? 8
  return concat([
    png.subarray(0, head),
    ...carried.map((c) => source.subarray(c.start, c.end)),
    ...chunks
      .slice(1)
      .filter((c) => !types.has(c.type))
      .map((c) => png.subarray(c.start, c.end)),
  ])
}

/**
 * A damaged text chunk or chunk structure of the opened PNG: a save that encodes the pixels
 * again refuses rather than drop or break what it cannot account for.
 */
export class PngTextError extends Error {
  /** the chunk's type (tEXt, zTXt or iTXt), or `structure` */
  readonly chunk: string
  constructor(
    chunk: Chunk | undefined,
    readonly keyword: string | undefined,
  ) {
    super(
      chunk
        ? `damaged PNG text: the ${chunk.type} chunk${keyword ? ` "${keyword}"` : ''} is damaged, so the picture is not saved over it`
        : 'damaged PNG structure: its chunks do not account for every byte up to IEND, so the picture is not saved over it',
    )
    this.chunk = chunk?.type ?? 'structure'
  }
}

/** a text chunk's keyword (1 to 79 Latin-1 bytes before a NUL, as PNG says), or undefined */
function keywordOf(chunk: Chunk): string | undefined {
  if (chunk.type !== 'tEXt' && chunk.type !== 'iTXt' && chunk.type !== 'zTXt') return undefined
  const nul = chunk.data.subarray(0, 80).indexOf(0)
  return nul < 1 ? undefined : fromLatin1(chunk.data.subarray(0, nul))
}

/** the most a compressed text is inflated to (the longest Info string, in UTF-8) */
const MAX_TEXT = 4 * 65_536
/** the most all of a picture's compressed texts are inflated to, together */
const MAX_INFLATED = 8 * MAX_TEXT

/**
 * zlib data inflated, or undefined when it is malformed or longer than MAX_TEXT or what is
 * `left` of the picture's budget; every byte inflated, kept or not, is taken from the budget
 */
function inflated(
  data: Uint8Array,
  left: { bytes: number },
  max = MAX_TEXT,
): Uint8Array | undefined {
  const parts: Uint8Array[] = []
  let size = 0
  const limit = Math.min(max, left.bytes)
  try {
    const stream = new Unzlib((chunk) => {
      size += chunk.length
      if (size > limit) throw new RangeError('too long')
      parts.push(chunk)
    })
    // in small pieces, so that no one piece inflates to much more than the limit
    for (let at = 0; at < data.length; at += 1024)
      stream.push(data.subarray(at, at + 1024), at + 1024 >= data.length)
  } catch {
    return undefined
  } finally {
    left.bytes = Math.max(0, left.bytes - size)
  }
  return concat(parts)
}

/**
 * `png` with `info` as iTXt chunks after IHDR, in place of the Info chunks of the keywords
 * whose text changed; the chunks of an unchanged keyword (a compressed or a localized
 * variant included) keep their bytes and place. `source`: the PNG the picture was opened
 * from when `png` is a new encode of it, whose text chunks (tEXt, zTXt, iTXt, Info or not)
 * the new file takes, byte for byte, after IHDR (not the XMP and EXIF: `isCarried`); a damaged one, or a source whose chunks do
 * not account for every byte up to IEND, throws PngTextError. `moved`: `PictureDoc.moved`.
 */
export function withPngInfo(
  png: Uint8Array,
  info: ImageInfo | undefined,
  source: Uint8Array = png,
  moved = false,
): Uint8Array {
  if (source !== png && isPng(source)) {
    if (!wellFormed(source)) throw new PngTextError(undefined, undefined)
    // every text chunk of the source, byte for byte, in place of the new encode's own (none,
    // from our encoders); a damaged one refuses the save rather than break the new file
    const carried = chunksOf(source).filter((c) => TEXT_CHUNKS.has(c.type))
    for (const c of carried) if (!whole(source, c)) throw new PngTextError(c, keywordOf(c))
    const chunks = chunksOf(png)
    const head = chunks[0]?.end ?? 8
    const rest = chunks
      .slice(1)
      .filter((c) => !TEXT_CHUNKS.has(c.type) || isXmp(c))
      .map((c) => png.subarray(c.start, c.end))
    const joined = concat([
      png.subarray(0, head),
      ...carried.filter((c) => !isCarried(c, moved)).map((c) => source.subarray(c.start, c.end)),
      ...rest,
    ])
    return withPngInfo(joined, info)
  }
  const read = pngTexts(png)
  const had = new Map(keywordsOf(infoOf(read.texts) ?? {}))
  // a keyword left unread (the inflate budget, a damaged chunk) was never shown: kept unless set
  const kept = (keyword: string, text: string | undefined) =>
    text === undefined ? read.unread.has(keyword) : had.get(keyword) === text
  const all = info ? keywordsOf(cleanMetadata(info)) : []
  const wanted = new Map(all)
  const entries = all.filter(([keyword, text]) => !kept(keyword, text))
  const chunks = chunksOf(png)
  const old = chunks.filter((c) => {
    const keyword = keywordOf(c) ?? ''
    return INFO_KEYWORDS.has(keyword) && !kept(keyword, wanted.get(keyword))
  })
  if (!entries.length && !old.length) return png
  const written = entries.map(([keyword, text]) =>
    // keyword, NUL, not compressed, method 0, no language tag, no translated keyword
    pngChunk('iTXt', concat([latin1(keyword), [0, 0, 0, 0, 0], utf8.encode(text)])),
  )
  // IHDR is the first chunk: the Info follows it; the other chunks keep their bytes
  const parts: Uint8Array[] = [png.subarray(0, chunks[0]?.end ?? 8), ...written]
  let at = chunks[0]?.end ?? 8
  for (const c of old) {
    parts.push(png.subarray(at, c.start))
    at = c.end
  }
  parts.push(png.subarray(at))
  return concat(parts)
}

/**
 * The text of each of the Info's keywords: the last tEXt, zTXt or iTXt chunk of the keyword
 * that holds a text, read from the end, so no earlier chunk of a keyword already found is
 * decoded; all compressed texts together inflate to at most MAX_INFLATED, and once that is
 * spent no compressed text is inflated at all. `unread`: the keywords with an Info chunk but
 * no text read (left by the budget, damaged, empty or giving no value).
 */
function pngTexts(b: Uint8Array): { texts: Map<string, string>; unread: Set<string> } {
  const out = new Map<string, string>()
  const seen = new Set<string>()
  const left = { bytes: MAX_INFLATED }
  const inflate = (data: Uint8Array) => (left.bytes > 0 ? inflated(data, left) : undefined)
  for (const chunk of chunksOf(b).reverse()) {
    const keyword = keywordOf(chunk)
    if (!keyword || !INFO_KEYWORDS.has(keyword) || out.has(keyword)) continue
    seen.add(keyword)
    const { data } = chunk
    const nul = keyword.length
    let text: string | undefined
    if (chunk.type === 'tEXt') text = fromLatin1(data.subarray(nul + 1))
    else if (chunk.type === 'zTXt') {
      // compression method 0, then the zlib Latin-1 text
      const bytes = data[nul + 1] === 0 ? inflate(data.subarray(nul + 2)) : undefined
      if (bytes) text = fromLatin1(bytes)
    } else {
      // iTXt: compression flag and method, language tag, translated keyword, then the text
      const lang = data.indexOf(0, nul + 3)
      const translated = lang < 0 ? -1 : data.indexOf(0, lang + 1)
      if (translated < 0) continue
      const raw = data.subarray(translated + 1)
      const bytes = data[nul + 1] === 0 ? raw : data[nul + 2] === 0 ? inflate(raw) : undefined
      if (bytes) text = new TextDecoder().decode(bytes)
    }
    // a text that gives the Info nothing (`Author=;`) is no text read: an earlier chunk's
    // may be, else the keyword is unread and its chunks kept
    if (text && infoOf(new Map([[keyword, text]]))) out.set(keyword, text)
  }
  return { texts: out, unread: new Set([...seen].filter((k) => !out.has(k))) }
}

/** the Info a PNG's text chunks hold, or undefined */
export function readPngInfo(png: Uint8Array): ImageInfo | undefined {
  return infoOf(pngTexts(png).texts)
}

/** the most a colour profile (a printer's is about 2 MB) or an XMP is inflated to */
const MAX_PROFILE = 4 * 1024 * 1024

/** a PNG's ICC profile (iCCP: a name, NUL, compression method 0, zlib data) */
export function pngProfile(png: Uint8Array): Uint8Array | undefined {
  const data = chunksOf(png).find((c) => c.type === 'iCCP')?.data
  return data && inflated(data.subarray(data.indexOf(0) + 2), { bytes: MAX_PROFILE }, MAX_PROFILE)
}

/** sRGB's gamma and its white, red, green and blue points as gAMA and cHRM hold them (× 100,000) */
const SRGB_GAMA = 45455
const SRGB_CHRM = [31270, 32900, 64000, 33000, 30000, 60000, 15000, 6000]

/** whether a browser shows the PNG's samples as they are stored: they are sRGB, or say nothing */
export function showsAsStored(png: Uint8Array): boolean {
  const chunks = new Map(chunksOf(png).map((c) => [c.type, c.data]))
  // it goes before a profile: HDR and wide-gamut pictures
  if (chunks.has('cICP')) return false
  if (chunks.has('iCCP')) {
    const profile = pngProfile(png)
    return !!profile && isRgbProfile(profile) && !profileLoss(profile).length
  }
  if (chunks.has('sRGB')) return true
  const near = (type: string, values: number[]) => {
    const data = chunks.get(type)
    if (!data) return true
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
    return (
      data.length === values.length * 4 &&
      values.every((v, i) => Math.abs(view.getUint32(i * 4) - v) < 500)
    )
  }
  return near('gAMA', [SRGB_GAMA]) && near('cHRM', SRGB_CHRM)
}

/** what saving over a PNG the browser decoded drops */
export function pngLosses(png: Uint8Array): Loss[] {
  const out = lossesOf(png)
  try {
    const profile = pngProfile(png)
    return profile ? [...out, ...profileLoss(profile)] : out
  } catch {
    // a damaged profile: the picture still opens
    return out
  }
}

/**
 * the XMP or the EXIF of a text chunk of ImageMagick's, some with the prefix of a JPEG's segment;
 * none where it is neither, or does not read
 */
function rawProfile(c: Chunk): { exif?: Uint8Array; xmp?: Uint8Array } | undefined {
  const body = c.data.subarray(c.data.indexOf(0) + 1)
  const max = 2 * MAX_PROFILE
  const bytes = c.type === 'zTXt' ? inflated(body.subarray(1), { bytes: max }, max) : body
  // the profile's name, its length, then the digits in lines
  const lines = /^\s*\S+\s+\d+\s([\da-f\s]*)$/i.exec(bytes ? fromLatin1(bytes) : '')?.[1] ?? ''
  const digits = lines.replace(/\s/g, '')
  const profile = Uint8Array.from({ length: digits.length >> 1 }, (_, i) =>
    parseInt(digits.slice(i * 2, i * 2 + 2), 16),
  )
  const head = fromLatin1(profile.subarray(0, 64))
  // a byte order mark or white space may come before the XML
  if (/^(?:http:[^<]*|ï»¿|\s)*</.test(head)) return { xmp: profile.subarray(profile.indexOf(0x3c)) }
  if (/^(?:Exif\0\0)?(?:II\*|MM\0)/.test(head))
    return { exif: head.startsWith('E') ? profile.subarray(6) : profile }
  return undefined
}

/** what a PNG holds beside its picture and Info: EXIF, XMP and profile */
export function pngParts(png: Uint8Array) {
  const chunks = chunksOf(png)
  const xmp = chunks.find(isXmp)?.data
  // after the keyword: NUL, two compression bytes, an empty language tag and translated keyword
  const text = xmp?.subarray(xmp.indexOf(0, xmp.indexOf(0, 20) + 1) + 1)
  const raws = chunks.filter(isRawProfile).map(rawProfile)
  const read = text && xmp?.[18] ? inflated(text, { bytes: MAX_PROFILE }, MAX_PROFILE) : text
  return {
    exif: chunks.find((c) => c.type === 'eXIf')?.data ?? raws.find((r) => r?.exif)?.exif,
    xmp: read ?? raws.find((r) => r?.xmp)?.xmp,
    icc: pngProfile(png),
    density: chunks.find((c) => c.type === 'pHYs')?.data,
  }
}

/** `png` with whole `added` chunks right after its header, before every chunk they must precede */
export function withChunksAfterHead(png: Uint8Array, added: Uint8Array[]): Uint8Array {
  const head = chunksOf(png)[0]?.end ?? 8
  return concat([png.subarray(0, head), ...added, png.subarray(head)])
}

/** the keyword of the picture's paper (docs/spec/image-editor.md, Brush options UI › Paper is the picture's) */
const PAPER_KEYWORD = 'GladOffice paper'

/** the paper a PNG was painted on, from its tEXt chunk; undefined when it names none we know */
export function readPngPaper(png: Uint8Array): PaperId | undefined {
  for (const c of chunksOf(png).reverse()) {
    if (c.type !== 'tEXt' || keywordOf(c) !== PAPER_KEYWORD) continue
    const paper = fromLatin1(c.data.subarray(PAPER_KEYWORD.length + 1))
    return isPaperId(paper) ? paper : undefined
  }
  return undefined
}

/** `png` with the picture's paper in one tEXt chunk after IHDR (none for smooth, the default), in place of any before */
export function withPngPaper(png: Uint8Array, paper: PaperId): Uint8Array {
  const chunks = chunksOf(png)
  const kept = chunks.slice(1).filter((c) => keywordOf(c) !== PAPER_KEYWORD)
  if (kept.length === chunks.length - 1 && paper === 'smooth') return png
  const head = chunks[0]?.end ?? 8
  return concat([
    png.subarray(0, head),
    ...(paper === 'smooth'
      ? []
      : [pngChunk('tEXt', concat([latin1(PAPER_KEYWORD), [0], latin1(paper)]))]),
    ...kept.map((c) => png.subarray(c.start, c.end)),
  ])
}

/** the Info of the texts read, by keyword */
function infoOf(texts: Map<string, string>): ImageInfo | undefined {
  const raw: Record<string, unknown> = {}
  for (const [keyword, text] of texts) {
    if (keyword === 'Title') raw.title = text
    else if (keyword === 'Description') raw.description = text
    else if (keyword === 'Source') raw.source = text
    else if (keyword === 'Author') raw.authors = splitNames(text).map((name) => ({ name }))
    else if (keyword === 'Copyright') Object.assign(raw, rightsIn(text))
  }
  const info = cleanMetadata(readMetadata(raw))
  return Object.keys(info).length ? info : undefined
}
