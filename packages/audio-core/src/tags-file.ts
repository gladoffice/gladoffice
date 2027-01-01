// SPDX-License-Identifier: Apache-2.0
/**
 * A sound file's own tags (docs/format/gladaudio.md, The project's tags; docs/spec/audio.md,
 * Tags). `readSoundTags` reads them back into a document's `meta` when the file opens, and
 * strictly: WAV `LIST INFO`, FLAC Vorbis comments, the comment packet of an Ogg Opus or
 * Vorbis (assembled across pages), an ID3v2.3 or 2.4 tag before an MP3 and an M4A's `ilst`. A damaged or
 * ambiguous tag, or a file whose kind of tags this version does not read, is reported
 * unreadable, never as no tags: an encode over the file would lose them. `soundInfo` adds
 * which files have their Info edited: only a WAV or a FLAC, whose Info is written by
 * encoding the whole file again (sound-write.ts). Tags are never rewritten in place (owner
 * decision, 2026-12-07). DOM-free.
 */
import { cutText } from '@gladoffice/platform/cut-text'
import {
  readMetadata,
  rightsIn,
  splitKeywords,
  splitNames,
  writableText,
  type Author,
} from '@gladoffice/gladformat/metadata'
import { CHAPTER_COMMENT, commentChapters, id3Frame, type Chapter } from './chapters'
import { oggCrc } from './encoders/ogg-mux'
import { LIMITS } from './project-fields'
import { cleanProjectMeta, type ProjectMeta } from './project-meta'
import { isGladsoundBytes, isScoreBytes } from './score-bytes'
import { ascii, concat, plainBytes, TAG_IDS, tagItems, type FlacBlock, type Kind } from './tags'

/**
 * the tags read but not mapped, which an encode carries byte for byte into a file with the
 * same kind of tags (docs/format/gladaudio.md, One save rule): each one's id and its bytes as
 * that kind writes them (tags.ts, Carried), `chunks` for a WAV's own
 */
export interface KeptTags {
  kind: Kind
  ids: string[]
  items: Uint8Array[]
  chunks: Uint8Array[]
}

/**
 * a file's tags as read: its meta, the tags kept to carry and the ids of those `lost`, read
 * but neither mapped nor carried (an encode over the file would drop them); or why they could
 * not be read with certainty. `credits`: every name under each role its tags give it, where
 * `meta` keeps one role a name. `chapters`: an MP3's, a FLAC's or an Ogg's, the document's labels
 */
export type SoundTagsRead =
  | {
      meta: ProjectMeta
      credits: Author[]
      chapters: Chapter[]
      kept: KeptTags
      lost: string[]
      unreadable?: undefined
    }
  | {
      meta?: undefined
      credits?: undefined
      chapters?: undefined
      kept?: undefined
      lost?: undefined
      unreadable: string
    }

/** what a reader found: the mapped tags, the ones kept to carry, the ones lost */
interface Read {
  found: Found
  ids: string[]
  items: Uint8Array[]
  chunks: Uint8Array[]
  lost: string[]
  chapters: Chapter[]
}
const emptyRead = (): Read => ({
  found: [],
  ids: [],
  items: [],
  chunks: [],
  lost: [],
  chapters: [],
})

/** tags an edit makes wrong or that only name a program: left out without a word */
const LEFT_OUT = new Set(['TSSE', 'TLEN', 'ENCODER', 'ISFT', '©too', 'iTunSMPB'])

/** why a tag is not read; thrown and caught inside this module */
class TagError extends Error {}
const fail = (why: string): never => {
  throw new TagError(why)
}

/** the fields of TAG_IDS, in its order */
const FIELDS = [
  'title',
  'artist',
  'composer',
  'lyricist',
  'description',
  'keywords',
  'rights',
  'album',
  'date',
] as const
/** a name two tags give takes the first of its roles in this order (README, In other formats) */
const RANK = { composer: 0, lyricist: 1, artist: 2 } as const
type Role = keyof typeof RANK

/** tags as found, in file order: the format's id and the text */
type Found = [id: string, value: string][]
/** a LIST INFO item; `end` before its pad byte */
interface Span {
  id: string
  at: number
  end: number
}

const le = (b: Uint8Array, at: number) =>
  (b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16) | (b[at + 3]! << 24)) >>> 0
const be = (b: Uint8Array, at: number) =>
  ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0

/** UTF-8, else Latin-1 (what older WAV and ID3 writers use) */
function decodeText(b: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b)
  } catch {
    return new TextDecoder('latin1').decode(b)
  }
}
/** UTF-8 only, as Vorbis comments must be */
const UTF8 = new TextDecoder('utf-8', { fatal: true })
function decodeUtf8(b: Uint8Array): string {
  try {
    return UTF8.decode(b)
  } catch {
    return fail('a comment is not UTF-8')
  }
}
const untilNul = (b: Uint8Array) => {
  const zero = b.indexOf(0)
  return zero < 0 ? b : b.subarray(0, zero)
}

/**
 * The project meta the tags say, by the README's import mapping; a second, different value of
 * a field that holds one goes into `lost`
 */
function toMeta(found: Found, kind: Kind, lost: string[] = []): ProjectMeta {
  const again = (id: string, had: unknown, now: unknown) => {
    if (had !== undefined && JSON.stringify(had) !== JSON.stringify(now)) lost.push(id)
    return had === undefined
  }
  const ids = TAG_IDS[kind]
  const names = new Map<string, Role>()
  const raw: Record<string, unknown> = {}
  const language: string[] = []
  const own: { album?: string; date?: string } = {}
  for (const [id, text] of found) {
    const value = writableText(text).trim()
    if (!value) continue
    if (kind === 'vorbis' && id === 'LANGUAGE') {
      language.push(value)
      continue
    }
    const field = FIELDS[ids.indexOf(id)]
    if (!field) continue
    if (field === 'artist' || field === 'composer' || field === 'lyricist') {
      for (const name of splitNames(value)) {
        const had = names.get(name)
        if (had === undefined || RANK[field] < RANK[had]) names.set(name, field)
      }
    } else if (field === 'album' || field === 'date') {
      const text = cutText(value, LIMITS.text)
      if (again(id, own[field], text)) own[field] = text
    } else if (field === 'rights') {
      if (again(id, raw.license ?? raw.licenseText, value)) Object.assign(raw, rightsIn(value))
    } else {
      const read = field === 'keywords' ? splitKeywords(value) : value
      if (again(id, raw[field], read)) raw[field] = read
    }
  }
  if (names.size) raw.authors = [...names].map(([name, role]) => ({ name, role }))
  if (language.length) raw.language = language
  // the shared reader cuts what is too long and leaves out what a field cannot hold
  return cleanProjectMeta({ ...readMetadata(raw), ...own })
}

/**
 * What the tag reader reads back from the tags `meta` is written as in this kind of tags:
 * the writer's items (tags.ts, tagItems) through the reader's own mapping, cuts and
 * splits, no bytes written (sound-write.ts, fitFields)
 */
export const readBackOf = (meta: ProjectMeta, kind: Kind): ProjectMeta =>
  toMeta(tagItems(meta, kind), kind)

export type Field = keyof ProjectMeta
/** the meta's fields in the groups a tag holds together */
export const GROUPS: Field[][] = [
  ['title'],
  ['authors'],
  ['description'],
  ['keywords'],
  ['license', 'licenseText'],
  ['album'],
  ['date'],
  ['language'],
  ['source'],
]

/**
 * a group's values to compare, structured: the authors as each role's names in order (an
 * author without a role is an artist), the one ordering the tags keep: each role has its own
 * tag, a list in order, and a writer puts the roles in its own order (sound-write.ts,
 * heldAuthors)
 */
export function groupValue(meta: ProjectMeta, fields: readonly Field[]): string {
  const byRole = (authors: ProjectMeta['authors']) => {
    const roles = new Map<string, string[]>()
    for (const a of authors ?? []) {
      const role = !a.role || a.role === 'author' ? 'artist' : a.role
      roles.set(role, [...(roles.get(role) ?? []), a.name])
    }
    return [...roles].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  }
  // a file has one text for the rights, whichever field it is in ours
  if (fields.includes('license')) return JSON.stringify(meta.license ?? meta.licenseText)
  return JSON.stringify(
    fields.map((field) => (field === 'authors' ? byRole(meta.authors) : meta[field])),
  )
}

// ── WAV ────────────────────────────────────────────────────────────────

const WAV_IDS = [...TAG_IDS.wav.filter(Boolean)]

/**
 * the chunks an encode writes itself (the sound's, our tags', our labels'), then filler, and
 * peaks and a checksum of the old sound. Any other (`smpl` loops, `bext`, `acid`, `id3 `) is
 * carried; the loops, as a FLAC's cue sheet, only with the sound as it was (sound-write.ts)
 */
const WAV_CHUNKS = ['fmt ', 'fact', 'data', 'LIST INFO', 'LIST adtl', 'cue ']
const WAV_OUT = [...WAV_CHUNKS, 'JUNK', 'junk', 'PAD ', 'FLLR', 'PEAK', 'levl', 'MD5 ']
/** another layout of the sound, or ours in a recovery copy */
const WAV_REFUSED = ['LIST wavl', 'slnt', 'plst', 'gSrc']

/**
 * A RIFF WAVE's LIST INFO items, strictly: the RIFF size is the file's and every chunk whole
 * with its pad byte; an RF64 or BW64 WAV, a damaged LIST INFO or two fail. The chunks to
 * carry go into `read`, and the loss of a cue point's note beside its label
 */
function parseWav(b: Uint8Array, read: Read): Span[] {
  const head = ascii(b, 0)
  if (head === 'RF64' || head === 'BW64')
    fail(`it is an ${head} WAV, whose tags this version does not read`)
  if (b.length < 12 || head !== 'RIFF' || ascii(b, 8) !== 'WAVE') fail('it is no RIFF WAVE')
  if (8 + le(b, 4) !== b.length) fail('its RIFF size does not match the file')
  let info: Span[] | undefined
  let data = 0
  const cues = { labl: new Set<number>(), note: new Set<number>() }
  for (let at = 12; at < b.length;) {
    if (at + 8 > b.length) fail('a chunk header is cut off')
    const id = ascii(b, at)
    const size = le(b, at + 4)
    const body = at + 8 + size
    if (id === 'LIST' && size < 4) fail('a LIST chunk is too short to name its type')
    const list = id === 'LIST' ? ascii(b, at + 8) : ''
    const name = list ? `LIST ${list}` : id
    if (WAV_REFUSED.includes(name))
      fail(`it has a ${name.trim()} chunk, whose tags or layout this version does not read`)
    if (body + (size & 1) > b.length) fail(`its ${name.trim()} chunk runs past the file`)
    if (!WAV_OUT.includes(name)) {
      read.ids.push(name.trim())
      read.chunks.push(b.subarray(at, body + (size & 1)))
    }
    if (list === 'adtl')
      for (let item = at + 12; item + 12 < body; item += 8 + le(b, item + 4) + (b[item + 4]! & 1))
        cues[ascii(b, item) as keyof typeof cues]?.add(le(b, item + 8))
    if (id === 'data') data++
    if (list === 'INFO') {
      if (info) fail('it has two LIST INFO chunks')
      info = infoItems(b, at + 12, body)
    }
    at = body + (size & 1)
  }
  if (data !== 1) fail('it has no data chunk or two')
  if ([...cues.note].some((cue) => cues.labl.has(cue))) read.lost.push('cue notes')
  return info ?? []
}

/** a LIST INFO's items, each whole up to the list's end */
function infoItems(b: Uint8Array, from: number, end: number): Span[] {
  const items: Span[] = []
  for (let at = from; at < end;) {
    if (at + 8 > end) fail('an item of its LIST INFO is cut off')
    const size = le(b, at + 4)
    const body = at + 8 + size
    if (body > end) fail('an item of its LIST INFO runs past the list')
    items.push({ id: ascii(b, at), at, end: body })
    at = Math.min(end, body + (size & 1))
  }
  return items
}

function wavRead(b: Uint8Array): Read {
  const read = emptyRead()
  for (const item of parseWav(b, read))
    if (WAV_IDS.includes(item.id))
      read.found.push([item.id, decodeText(untilNul(b.subarray(item.at + 8, item.end)))])
    else if (!LEFT_OUT.has(item.id)) {
      const bytes = b.subarray(item.at, item.end)
      read.ids.push(item.id)
      read.items.push(bytes.length % 2 ? concat([bytes, new Uint8Array(1)]) : bytes)
    }
  return read
}

// ── Vorbis comments (FLAC and Ogg) ─────────────────────────────────────

const VORBIS_IDS = [...TAG_IDS.vorbis.filter(Boolean), 'LANGUAGE']

/**
 * A Vorbis comment structure between `from` and `end`: every comment whole, with a valid
 * name and an "="; `trailing` lets bytes follow the last comment (Ogg's framing bit, Opus's
 * extra data), a FLAC block may not have them. Our comments, the others kept whole with their
 * length, and where the last one stops.
 */
function commentList(
  b: Uint8Array,
  from: number,
  end: number,
  trailing: boolean,
): { read: Read; stop: number } {
  if (from + 8 > end) fail('its comment header is cut off')
  const vendorEnd = from + 4 + le(b, from)
  if (vendorEnd + 4 > end) fail('its vendor string runs past the comments')
  decodeUtf8(b.subarray(from + 4, vendorEnd))
  const count = le(b, vendorEnd)
  const read = emptyRead()
  const chapters = new Map<string, string[]>()
  let at = vendorEnd + 4
  for (let i = 0; i < count; i++) {
    if (at + 4 > end) fail('a comment is cut off')
    const stop = at + 4 + le(b, at)
    if (stop > end) fail('a comment runs past the comments')
    let eq = at + 4
    for (; eq < stop && b[eq] !== 0x3d; eq++)
      if (b[eq]! < 0x20 || b[eq]! > 0x7d) fail('a comment name holds a character names cannot')
    if (eq === stop) fail('a comment has no "="')
    // every comment, ours or not, is UTF-8 (RFC 9639, 8.6)
    const value = decodeUtf8(b.subarray(eq + 1, stop))
    const id = new TextDecoder('latin1').decode(b.subarray(at + 4, eq)).toUpperCase()
    if (VORBIS_IDS.includes(id)) read.found.push([id, value])
    else if (CHAPTER_COMMENT.test(id)) {
      const values = chapters.get(id)
      if (values) values.push(value)
      else chapters.set(id, [value])
    } else if (!LEFT_OUT.has(id)) {
      read.ids.push(id)
      read.items.push(b.subarray(at, stop))
    }
    at = stop
  }
  if (!trailing && at !== end) fail('its comment block holds bytes after the last comment')
  return { read: { ...read, ...commentChapters(chapters) }, stop: at }
}

// ── FLAC ───────────────────────────────────────────────────────────────

/**
 * A FLAC's comments, its metadata blocks read strictly (RFC 9639, 8): STREAMINFO first and
 * once, no block past the file or of type 127, at most one VORBIS_COMMENT
 */
function flacRead(b: Uint8Array): Read {
  const comment = flacBlocks(b).find((block) => block.type === 4)
  return comment ? commentList(b, comment.at, comment.end, false).read : emptyRead()
}

/** the metadata blocks of a FLAC whose tags read (flacRead), each body's span */
function flacBlocks(b: Uint8Array): { type: number; at: number; end: number }[] {
  const blocks: { type: number; at: number; end: number }[] = []
  let at = 4
  for (let last = false, first = true; !last; first = false) {
    if (at + 4 > b.length) fail('its metadata blocks run past the file')
    const type = b[at]! & 0x7f
    last = (b[at]! & 0x80) !== 0
    const size = (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!
    if (at + 4 + size > b.length) fail('a metadata block runs past the file')
    if (type === 127) fail('a metadata block has the invalid type 127')
    if (first !== (type === 0) || (type === 0 && size !== 34))
      fail('its STREAMINFO block is missing, repeated or of the wrong size')
    if (type === 4 && blocks.some((block) => block.type === 4))
      fail('it has two VORBIS_COMMENT blocks')
    blocks.push({ type, at: at + 4, end: at + 4 + size })
    at += 4 + size
  }
  return blocks
}

/**
 * APPLICATION, CUESHEET and PICTURE (RFC 9639, 8.1): the blocks an encode does not write
 * itself. A cue sheet goes only with the sound as it was (sound-write.ts).
 */
export const CUE_SHEET = 5
const FLAC_CARRIED = new Set([2, CUE_SHEET, 6])

/**
 * a FLAC's application, cue sheet and picture blocks, in order, to carry into a new encode;
 * none from any other file or from a FLAC whose blocks do not read (its Info is locked, its
 * tags kept as read)
 */
export function flacCarried(given: Uint8Array): FlacBlock[] {
  const bytes = plainBytes(given)
  if (ascii(bytes, 0) !== 'fLaC') return []
  try {
    return flacBlocks(bytes)
      .filter((block) => FLAC_CARRIED.has(block.type))
      .map((block) => ({ type: block.type, body: bytes.subarray(block.at, block.end) }))
  } catch (error) {
    if (error instanceof TagError) return []
    throw error
  }
}

// ── Ogg ────────────────────────────────────────────────────────────────

/** the most of a comment packet assembled */
const MAX_PACKET = 1 << 24

interface Page {
  flags: number
  serial: number
  lacing: number
  count: number
  data: number
  end: number
}

/** an Ogg page's header; `checked`: whole, with its checksum right */
function oggPage(b: Uint8Array, at: number, checked: boolean): Page {
  if (at + 27 > b.length || ascii(b, at) !== 'OggS' || b[at + 4] !== 0)
    fail('an Ogg page is damaged or cut off')
  const count = b[at + 26]!
  const lacing = at + 27
  let size = 0
  for (let i = 0; i < count; i++) size += b[lacing + i] ?? 0
  const end = lacing + count + size
  if (checked) {
    if (end > b.length) fail('an Ogg page is cut off')
    const page = b.slice(at, end)
    page.fill(0, 22, 26)
    if (oggCrc(page) !== le(b, at + 22)) fail('an Ogg page checksum is wrong')
  }
  return { flags: b[at + 5]!, serial: le(b, at + 14), lacing, count, data: lacing + count, end }
}

/**
 * The comments of an Ogg Opus or Vorbis: its second packet, assembled across its pages; one
 * stream only (no second stream chained or multiplexed), a Vorbis header with its framing bit
 */
function oggRead(b: Uint8Array): Read {
  const first = oggPage(b, 0, true)
  if (!(first.flags & 2)) fail('its first Ogg page begins no stream')
  const opus = ascii(b, first.data, 8) === 'OpusHead'
  if (!opus && ascii(b, first.data, 7) !== '\x01vorbis')
    fail('the tags of this Ogg codec are not read')
  const parts: Uint8Array[] = []
  let size = 0
  let at = first.end
  for (let n = 0, ended = false; !ended; n++) {
    const page = oggPage(b, at, true)
    if (page.serial !== first.serial || page.flags & 2)
      fail('the Ogg file holds more than one stream')
    if ((page.flags & 1) !== (n ? 1 : 0)) fail('an Ogg page breaks its comment packet')
    let stop = page.data
    for (let i = 0; i < page.count && !ended; i++) {
      stop += b[page.lacing + i]!
      ended = b[page.lacing + i]! < 255
    }
    parts.push(b.subarray(page.data, stop))
    size += stop - page.data
    if (size > MAX_PACKET) fail('its comment packet passes 16 MiB')
    at = page.end
  }
  // the rest: pages of this stream only
  while (at + 27 <= b.length) {
    const page = oggPage(b, at, false)
    if (page.serial !== first.serial || page.flags & 2)
      fail('the Ogg file holds more than one stream')
    at = page.end
  }
  const packet = concat(parts)
  const head = opus ? 'OpusTags' : '\x03vorbis'
  if (ascii(packet, 0, head.length) !== head) fail('its comment packet is missing')
  const list = commentList(packet, head.length, packet.length, true)
  if (!opus && !((packet[list.stop] ?? 0) & 1)) fail('its Vorbis comment header has no framing bit')
  return list.read
}

// ── ID3 ────────────────────────────────────────────────────────────────

/** ID3v2.3's date frames, read as one date; some programs write them into ID3v2.4 too */
const V23_DATE = ['TYER', 'TDAT', 'TIME']
const ID3_IDS = [...TAG_IDS.id3.filter(Boolean), ...V23_DATE]
/**
 * ID3v2.3 frames never carried into an ID3v2.4 tag: those it dropped (ID3v2.4 changes, 3)
 */
const V23_ONLY = ['EQUA', 'IPLS', 'RVAD', 'TORY', 'TRDA', 'TSIZ']

/** a synchsafe size: each of its four bytes under 0x80 */
function synchsafe(b: Uint8Array, at: number, what: string): number {
  let n = 0
  for (let i = 0; i < 4; i++) {
    if (b[at + i]! & 0x80) fail(`${what} has a size that is not synchsafe`)
    n = (n << 7) | b[at + i]!
  }
  return n
}

/** ID3 text in its encoding byte's encoding (0 Latin-1, 1 UTF-16 with a BOM, 2 UTF-16BE, 3 UTF-8) */
function id3Text(enc: number, b: Uint8Array): string {
  if (enc === 3) return new TextDecoder('utf-8').decode(b)
  if (enc === 0) return new TextDecoder('latin1').decode(b)
  const be16 = enc === 2 || (b[0] === 0xfe && b[1] === 0xff)
  const bom = enc === 1 && ((b[0] === 0xfe && b[1] === 0xff) || (b[0] === 0xff && b[1] === 0xfe))
  return new TextDecoder(be16 ? 'utf-16be' : 'utf-16le', { ignoreBOM: true }).decode(
    b.subarray(bom ? 2 : 0, b.length - (b.length & 1)),
  )
}

/** a frame's text: a text frame's values with "; " between, a COMM's text if its description is empty */
export function id3Value(id: string, body: Uint8Array): string | undefined {
  const enc = body[0] ?? 0xff
  if (enc > 3) fail(`its ${id} frame is empty or of an unknown text encoding`)
  if (id !== 'COMM')
    return id3Text(enc, body.subarray(1))
      .split('\0')
      .map((s) => s.trim())
      .filter(Boolean)
      .join('; ')
  // encoding, language, then the description and the text, a NUL (two when wide) between
  if (body.length < 4) fail('its COMM frame is malformed')
  const rest = body.subarray(4)
  const wide = enc === 1 || enc === 2
  let at = 0
  while (at < rest.length && !(rest[at] === 0 && (!wide || rest[at + 1] === 0))) at += wide ? 2 : 1
  if (at >= rest.length) fail('its COMM frame is malformed')
  // the description decoded first: a UTF-16 one is its BOM alone when empty
  if (id3Text(enc, rest.subarray(0, at))) return undefined
  return id3Text(enc, rest.subarray(at + (wide ? 2 : 1)))
}

/**
 * A CHAP frame's chapter; undefined for one that is damaged or holds a frame with flags. The
 * sizes inside are a v2.3 tag's or synchsafe, whichever ends with the frame: FFmpeg writes the
 * first into a v2.4 tag too, where the two differ over 127 bytes.
 */
function chapterOf(b: Uint8Array): Chapter | undefined {
  const from = b.indexOf(0) + 1
  if (!from || from + 16 > b.length) return undefined
  for (const bits of [8, 7]) {
    const chapter = { at: be(b, from) / 1000, end: be(b, from + 4) / 1000, text: '' }
    const more: Uint8Array[] = []
    let at = from + 16
    while (at + 10 <= b.length) {
      const size = b.subarray(at + 4, at + 8).reduce((sum, n) => sum * 2 ** bits + n, 0)
      const end = at + 10 + size
      if (end > b.length || b[at + 8] || b[at + 9]) break
      const id = ascii(b, at)
      const body = b.subarray(at + 10, end)
      if (id === 'TIT2' && body[0]! < 4) chapter.text ||= id3Value(id, body) ?? ''
      else more.push(id3Frame(id, body))
      at = end
    }
    if (at === b.length) return more.length ? { ...chapter, more } : chapter
  }
  return undefined
}

/** an ID3v2.3 year, day and month, hour and minute as one date (2026-12-24T18:30) */
function v23Date(parts: Record<string, string>): string | undefined {
  const [year, day, time] = V23_DATE.map((id) => parts[id] ?? '')
  if (!/^\d{4}$/.test(year!)) return undefined
  if (!/^\d{4}$/.test(day!)) return year
  const date = `${year}-${day!.slice(2)}-${day!.slice(0, 2)}`
  return /^\d{4}$/.test(time!) ? `${date}T${time!.slice(0, 2)}:${time!.slice(2)}` : date
}

export const isMpegFrame = (b: Uint8Array, at = 0): boolean =>
  b[at] === 0xff && (b[at + 1]! & 0xe0) === 0xe0

/**
 * The ID3v2.3 or 2.4 tag at the start, strictly: no unsynchronisation, extended header or
 * unknown flag, synchsafe sizes, every frame whole, zeros after the frames, a footer where
 * the header says, MPEG audio after it, and none of our frames compressed, encrypted or
 * otherwise encoded. Without one, an ID3v1 or APE tag at the end is not read.
 */
function id3Read(b: Uint8Array): Read {
  if (ascii(b, 0, 3) !== 'ID3') {
    if (b.length >= 128 && ascii(b, b.length - 128, 3) === 'TAG') fail('its ID3v1 tag is not read')
    if (new TextDecoder('latin1').decode(b.subarray(-200)).includes('APETAGEX'))
      fail('its APE tag is not read')
    return emptyRead()
  }
  const version = b[3]!
  if (version !== 3 && version !== 4) fail(`its ID3v2.${version} tag is not read`)
  const flags = b[5]!
  if (flags & 0x80) fail('its ID3 tag uses unsynchronisation')
  if (flags & 0x40) fail('its ID3 tag has an extended header')
  if (flags & (version === 4 ? 0x0f : 0x1f))
    fail('its ID3 tag has flags this version does not know')
  const end = 10 + synchsafe(b, 6, 'its ID3 tag')
  if (end > b.length) fail('its ID3 tag runs past the file')
  const read = emptyRead()
  const dates: Record<string, string> = {}
  let contents = 0
  let at = 10
  while (at + 10 <= end && b[at] !== 0) {
    const id = ascii(b, at)
    if (!/^[A-Z0-9]{4}$/.test(id)) fail('an ID3 frame has a malformed id')
    const size = version === 4 ? synchsafe(b, at + 4, `its ${id} frame`) : be(b, at + 4)
    if (at + 10 + size > end) fail(`its ${id} frame runs past the tag`)
    const body = b.subarray(at + 10, at + 10 + size)
    let text: string | undefined
    if (ID3_IDS.includes(id)) {
      if (b[at + 9]! & (version === 4 ? 0x4f : 0xe0))
        fail(`its ${id} frame is compressed, encrypted or otherwise encoded`)
      text = id3Value(id, body)
      if (V23_DATE.includes(id)) dates[id] ??= text ?? ''
      else if (text !== undefined) read.found.push([id, text])
    }
    if (id === 'CHAP') {
      const chapter = b[at + 8] || b[at + 9] ? undefined : chapterOf(body)
      if (chapter) read.chapters.push(chapter)
      else read.lost.push(id)
    } else if (id === 'CTOC') {
      // one list of all chapters is written again (chapters.ts); parts with lists of their own are not
      if (contents++) read.lost.push(id)
    }
    // a frame we do not map (a COMM with a description too) goes into the new ID3v2.4 tag as
    // it is, but one with flags, whose meaning differs between the versions, or a frame
    // ID3v2.4 no longer has
    else if (text === undefined && !LEFT_OUT.has(id)) {
      if (b[at + 8] || b[at + 9] || (version === 3 && V23_ONLY.includes(id))) read.lost.push(id)
      else {
        read.ids.push(id)
        read.items.push(id3Frame(id, body))
      }
    }
    at += 10 + size
  }
  for (; at < end; at++) if (b[at]) fail('its ID3 tag holds bytes after its frames')
  let audio = end
  if (flags & 0x10) {
    if (ascii(b, end, 3) !== '3DI') fail('its ID3 footer is missing')
    audio += 10
  }
  while (audio < b.length && b[audio] === 0) audio++
  if (audio < b.length && !isMpegFrame(b, audio))
    fail('its ID3 tag is followed by something other than MPEG audio')
  const date = v23Date(dates)
  if (date && !read.found.some(([id, text]) => id === 'TDRC' && text))
    read.found.push(['TDRC', date])
  return read
}

// ── M4A ────────────────────────────────────────────────────────────────

/** the MP4 boxes from `from` to `end`; only the file's last may leave its size open */
function mp4Boxes(b: Uint8Array, from: number, end: number) {
  const boxes: { id: string; body: number; end: number }[] = []
  for (let at = from; at + 8 <= end;) {
    const long = be(b, at) === 1
    const body = at + (long ? 16 : 8)
    const size = long
      ? be(b, at + 8) * 2 ** 32 + be(b, at + 12)
      : be(b, at) || (from ? 0 : end - at)
    if (size < body - at || at + size > end) fail('an M4A box runs past the file')
    boxes.push({ id: ascii(b, at + 4), body, end: at + size })
    at += size
  }
  return boxes
}

/** an M4A's `ilst` items we map; its others, its cover and its chapters only by name */
function m4aRead(b: Uint8Array): Read {
  const read = emptyRead()
  const inside = (box = { body: 0, end: 0 }) => mp4Boxes(b, box.body, box.end)
  const top = mp4Boxes(b, 0, b.length)
  const movie = top.find((box) => box.id === 'moov')
  const moov = inside(movie)
  if ([...top, ...moov].some((box) => box.id === 'meta') || top.some((box) => box.id === 'udta'))
    fail('its M4A tags are not where this version reads them')
  const udta = moov.find((box) => box.id === 'udta')
  const names: Record<string, string> = { covr: 'cover', chpl: 'chapters' }
  for (const box of inside(udta)) {
    if (!['meta', 'free', 'skip'].includes(box.id)) read.ids.push(names[box.id] ?? box.id)
    if (box.id !== 'meta') continue
    // QuickTime's has no version before its boxes
    const from = box.body + (ascii(b, box.body + 4) === 'hdlr' ? 0 : 4)
    for (const item of inside(mp4Boxes(b, from, box.end).find((list) => list.id === 'ilst'))) {
      const parts = inside(item)
      const value = (id: string, skip: number) =>
        parts.filter((p) => p.id === id).map((p) => decodeText(b.subarray(p.body + skip, p.end)))
      const id = item.id === '----' ? (value('name', 4)[0] ?? item.id) : item.id
      if (TAG_IDS.mp4.includes(id)) read.found.push([id, value('data', 8).join('; ')])
      else if (!LEFT_OUT.has(id)) read.ids.push(names[id] ?? id)
    }
  }
  // or in a track of their own
  const tracks = new TextDecoder('latin1').decode(b.subarray(movie?.body, movie?.end ?? 0))
  if (/tref[^]{4}chap/.test(tracks) && !read.ids.includes('chapters')) read.ids.push('chapters')
  return read
}

// ── the file ───────────────────────────────────────────────────────────

/**
 * The project meta a sound file's own tags say (`{}` for none), the tags it does not map,
 * kept to carry or lost; or why they cannot be read with certainty: a damaged or ambiguous
 * tag, or a kind of tags this version does not read.
 */
export function readSoundTags(given: Uint8Array): SoundTagsRead {
  const bytes = plainBytes(given)
  const done = (read: Read, kind: Kind): SoundTagsRead => ({
    meta: toMeta(read.found, kind, read.lost),
    credits: read.found.flatMap(([id, text]) => {
      const role = FIELDS[TAG_IDS[kind].indexOf(id)]
      return role && role in RANK
        ? splitNames(writableText(text)).map((name) => ({ name, role }))
        : []
    }),
    chapters: read.chapters,
    kept: { kind, ids: read.ids, items: read.items, chunks: read.chunks },
    // each id once: a file has a frame for every chapter
    lost: [...new Set(read.lost)],
  })
  try {
    const head = ascii(bytes, 0)
    if (head === 'RIFF' || head === 'RF64' || head === 'BW64') return done(wavRead(bytes), 'wav')
    if (head === 'fLaC') return done(flacRead(bytes), 'vorbis')
    if (head === 'OggS') return done(oggRead(bytes), 'vorbis')
    if (ascii(bytes, 0, 3) === 'ID3' || isMpegFrame(bytes)) return done(id3Read(bytes), 'id3')
    if (ascii(bytes, 4) === 'ftyp') return done(m4aRead(bytes), 'mp4')
    // our own documents have their Info and no tags beside it
    if (isGladsoundBytes(bytes) || isScoreBytes(bytes)) return done(emptyRead(), 'vorbis')
    return fail('the tags of this file type are not read')
  } catch (err) {
    return { unreadable: err instanceof TagError ? err.message : 'its tags are damaged' }
  }
}

/**
 * Why an encode over this file would lose some of its tags, or undefined: tags not read with
 * certainty, or read but neither mapped nor carried (docs/format/gladaudio.md, One save rule)
 */
export function tagLoss(bytes: Uint8Array): string | undefined {
  const read = readSoundTags(bytes)
  if (read.unreadable !== undefined) return `its tags could not be read (${read.unreadable})`
  return read.lost.length ? `its tags ${read.lost.join(', ')} cannot be written again` : undefined
}

/** what an Info edit of any file but a WAV or a FLAC is told */
const INFO_REFUSED =
  "Info can't be written into this file type without encoding its sound again: export it as WAV or FLAC, or save it as a .gladaudio project, and edit the Info there"

/**
 * a sound file's Info: its meta, and why it cannot be edited (unreadable, or no WAV or FLAC); its
 * chapters, where it has any
 */
export interface SoundInfo {
  meta: ProjectMeta
  chapters?: Chapter[]
  locked?: string
}

/**
 * A sound file's Info as a document opens it (docs/spec/audio.md, Tags). Tags read stay the
 * document's Info, carried into every save and export; any but a WAV's or a FLAC's are locked
 * for editing (review r7), and tags that could not be read at all give none, locked: an edit
 * would write over them.
 */
export function soundInfo(given: Uint8Array): SoundInfo {
  const read = readSoundTags(given)
  if (read.unreadable !== undefined)
    return {
      meta: {},
      locked: `this sound file's tags could not be read with certainty (${read.unreadable}), so its Info is not edited: an edit would write over them. Export it as WAV or FLAC, or save it as a .gladaudio project, and edit the Info there`,
    }
  const bytes = plainBytes(given)
  const head = ascii(bytes, 0)
  const held = {
    meta: read.meta,
    ...(read.chapters.length ? { chapters: read.chapters } : {}),
  }
  if (head !== 'RIFF' && head !== 'fLaC')
    return { ...held, locked: `its tags are shown as read, not checked. ${INFO_REFUSED}` }
  // a name cleared from the Info would stay in any chunk but these, unseen
  const named = read.kept.chunks.map((c) => ascii(c, 0).trim())
  const other = named.filter((id) => !['smpl', 'inst', 'acid', 'strc'].includes(id)).join(', ')
  if (other)
    return {
      meta: read.meta,
      locked: `this WAV may also hold its tags in its ${other} chunk, which an edit would leave as it was: export it as FLAC, or save it as a .gladaudio project, and edit the Info there`,
    }
  return held
}
