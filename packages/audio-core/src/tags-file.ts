// SPDX-License-Identifier: Apache-2.0
/**
 * A sound file's own tags (docs/format/gladaudio.md, The project's tags; docs/spec/audio.md,
 * Tags). `readSoundTags` reads them back into a document's `meta` when the file opens, and
 * strictly: WAV `LIST INFO`, FLAC Vorbis comments, the comment packet of an Ogg Opus or
 * Vorbis (assembled across pages) and an ID3v2.3 or 2.4 tag before an MP3. A damaged or
 * ambiguous tag, or a file whose kind of tags this version does not read, is reported
 * unreadable, never as no tags: the document then refuses Info edits. `retagSound` writes Info
 * into a WAV or a FLAC in place: only the tags of the fields that changed are replaced, and
 * every other byte stays as it was; every other file is refused, since an Info-only save would
 * need its sound encoded again. DOM-free; loaded only for a file that may have tags and for
 * such a save.
 */
import {
  cut,
  isSpdxExpression,
  readMetadata,
  splitKeywords,
  splitNames,
  writableText,
} from '@gladoffice/gladformat/metadata'
import { oggCrc } from './encoders/ogg-mux'
import { LIMITS } from './project-fields'
import { cleanProjectMeta, type ProjectMeta } from './project-meta'
import {
  ascii,
  commentItem,
  concat,
  FLAC_BLOCK_MAX,
  infoItem,
  le32,
  TAG_IDS,
  tagItems,
  utf8,
  type Kind,
} from './tags'

/** a file's tags as read: its meta, or why they could not be read with certainty */
export type SoundTagsRead =
  { meta: ProjectMeta; unreadable?: undefined } | { meta?: undefined; unreadable: string }
/** a file with its tags rewritten in place, or why it was refused */
export type Retagged = { bytes: Uint8Array } | { refused: string }

/** why a tag is not read or rewritten; thrown and caught inside this module */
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
/** a part of the file: a chunk, a LIST INFO item, a comment; `end` past its pad byte */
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
const untilNul = (b: Uint8Array) => {
  const zero = b.indexOf(0)
  return zero < 0 ? b : b.subarray(0, zero)
}

/** The project meta the tags say, by the README's import mapping. */
function toMeta(found: Found, kind: Kind): ProjectMeta {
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
    } else if (field === 'album' || field === 'date') own[field] ??= cut(value, LIMITS.text)
    else if (field === 'rights') {
      if (raw.license === undefined && raw.licenseText === undefined)
        raw[isSpdxExpression(value) ? 'license' : 'licenseText'] = value
    } else if (raw[field] === undefined)
      raw[field] = field === 'keywords' ? splitKeywords(value) : value
  }
  if (names.size) raw.authors = [...names].map(([name, role]) => ({ name, role }))
  if (language.length) raw.language = language
  // the shared reader cuts what is too long and leaves out what a field cannot hold
  return cleanProjectMeta({ ...readMetadata(raw), ...own })
}

/** the tag ids of a format this module reads and writes: each field's, and LANGUAGE */
const ownIds = (kind: Kind) => [
  ...TAG_IDS[kind].filter(Boolean),
  ...(kind === 'vorbis' ? ['LANGUAGE'] : []),
]

/**
 * The tags `after` changes from `before`: each id whose values differ, with its new values,
 * in TAG_IDS order. A field the user did not change keeps the file's own tags, even those
 * the reader cut or left out.
 */
function changedTags(before: ProjectMeta, after: ProjectMeta, kind: Kind): Map<string, string[]> {
  const group = (meta: ProjectMeta) => {
    const out = new Map<string, string[]>()
    for (const [id, value] of tagItems(meta, kind)) out.set(id, [...(out.get(id) ?? []), value])
    return out
  }
  const was = group(before)
  const now = group(after)
  const out = new Map<string, string[]>()
  for (const id of ownIds(kind)) {
    const values = now.get(id) ?? []
    if ((was.get(id) ?? []).join('\0') !== values.join('\0')) out.set(id, values)
  }
  return out
}

// ── WAV ────────────────────────────────────────────────────────────────

const WAV_IDS = ownIds('wav')

interface Wav {
  chunks: Span[]
  info?: { chunk: Span; items: Span[] }
}

/**
 * A RIFF WAVE's chunks and its one LIST INFO. Strict (for a rewrite): the RIFF size is the
 * file's and every chunk whole with its pad byte. Otherwise a cut chunk ends the walk, unless
 * it is the LIST INFO. A damaged LIST INFO, or two, fails either way.
 */
function parseWav(b: Uint8Array, strict: boolean): Wav {
  const head = ascii(b, 0)
  if (head === 'RF64' || head === 'BW64')
    fail(`it is an ${head} WAV, whose tags this version does not read or write`)
  if (b.length < 12 || head !== 'RIFF' || ascii(b, 8) !== 'WAVE') fail('it is no RIFF WAVE')
  const riffEnd = 8 + le(b, 4)
  if (strict && riffEnd !== b.length) fail('its RIFF size does not match the file')
  const end = Math.min(riffEnd, b.length)
  const chunks: Span[] = []
  let info: Wav['info']
  for (let at = 12; at < end;) {
    if (at + 8 > end) {
      if (strict) fail('a chunk header is cut off')
      break
    }
    const id = ascii(b, at)
    const size = le(b, at + 4)
    const body = at + 8 + size
    const isInfo = id === 'LIST' && size >= 4 && at + 12 <= end && ascii(b, at + 8) === 'INFO'
    if (body > end) {
      if (strict || isInfo) fail(`its ${isInfo ? 'LIST INFO' : id} chunk runs past the file`)
      break
    }
    if (strict && body + (size & 1) > end) fail(`its ${id} chunk has no pad byte`)
    const chunk = { id, at, end: Math.min(end, body + (size & 1)) }
    chunks.push(chunk)
    if (isInfo) {
      if (info) fail('it has two LIST INFO chunks')
      info = { chunk, items: infoItems(b, at + 12, body) }
    }
    at = chunk.end
  }
  return { chunks, ...(info ? { info } : {}) }
}

/** a LIST INFO's items, each whole up to the list's end (an odd last one may lack its pad) */
function infoItems(b: Uint8Array, from: number, end: number): Span[] {
  const items: Span[] = []
  for (let at = from; at < end;) {
    if (at + 8 > end) fail('an item of its LIST INFO is cut off')
    const size = le(b, at + 4)
    const body = at + 8 + size
    if (body > end) fail('an item of its LIST INFO runs past the list')
    items.push({ id: ascii(b, at), at, end: Math.min(end, body + (size & 1)) })
    at = items[items.length - 1]!.end
  }
  return items
}

const wavFound = (b: Uint8Array, wav: Wav): Found =>
  (wav.info?.items ?? [])
    .filter((item) => WAV_IDS.includes(item.id))
    .map((item) => [
      item.id,
      decodeText(untilNul(b.subarray(item.at + 8, item.at + 8 + le(b, item.at + 4)))),
    ])

/** the WAV with the changed tags' items replaced in its LIST INFO, in place (or one added) */
function retagWav(b: Uint8Array, tags: ProjectMeta): Uint8Array {
  const wav = parseWav(b, true)
  const plan = changedTags(toMeta(wavFound(b, wav), 'wav'), tags, 'wav')
  if (!plan.size) return b
  const items: Uint8Array[] = [utf8('INFO')]
  const done = new Set<string>()
  const add = (id: string) => {
    done.add(id)
    for (const value of plan.get(id)!) items.push(infoItem(id, value))
  }
  for (const item of wav.info?.items ?? []) {
    if (!plan.has(item.id)) {
      // another item as it was, its own pad byte included; an odd last one gets one
      const raw = b.subarray(item.at, item.end)
      items.push(raw.length % 2 ? concat([raw, new Uint8Array(1)]) : raw)
    } else if (!done.has(item.id)) add(item.id)
  }
  for (const id of plan.keys()) if (!done.has(id)) add(id)
  const body = concat(items)
  const list = body.length > 4 ? concat([utf8('LIST'), le32(body.length), body]) : body.subarray(4)
  const parts = [b.subarray(0, 12)]
  for (const c of wav.chunks) parts.push(c === wav.info?.chunk ? list : b.subarray(c.at, c.end))
  if (!wav.info) parts.push(list)
  const out = concat(parts)
  if (out.length - 8 > 0xffffffff) fail('the file would pass 4 GiB, the most a RIFF holds')
  new DataView(out.buffer).setUint32(4, out.length - 8, true)
  return out
}

// ── Vorbis comments (FLAC and Ogg) ─────────────────────────────────────

const VORBIS_IDS = ownIds('vorbis')

interface Comments {
  /** where the structure starts, its vendor string's length first */
  at: number
  end: number
  vendorEnd: number
  count: number
  /** our comments only: the others are never taken apart */
  items: Span[]
}

/**
 * A Vorbis comment structure between `from` and `end`: every comment whole, with a valid
 * name and an "="; `trailing` lets bytes follow the last comment (Ogg's framing bit, Opus's
 * extra data), a FLAC block may not have them
 */
function commentList(b: Uint8Array, from: number, end: number, trailing: boolean): Comments {
  if (from + 8 > end) fail('its comment header is cut off')
  const vendorEnd = from + 4 + le(b, from)
  if (vendorEnd + 4 > end) fail('its vendor string runs past the comments')
  const count = le(b, vendorEnd)
  const items: Span[] = []
  let at = vendorEnd + 4
  for (let i = 0; i < count; i++) {
    if (at + 4 > end) fail('a comment is cut off')
    const stop = at + 4 + le(b, at)
    if (stop > end) fail('a comment runs past the comments')
    let eq = at + 4
    for (; eq < stop && b[eq] !== 0x3d; eq++)
      if (b[eq]! < 0x20 || b[eq]! > 0x7d) fail('a comment name holds a character names cannot')
    if (eq === stop) fail('a comment has no "="')
    if (eq - at - 4 <= 11) {
      const id = ascii(b, at + 4, eq - at - 4).toUpperCase()
      if (VORBIS_IDS.includes(id)) items.push({ id, at, end: stop })
    }
    at = stop
  }
  if (!trailing && at !== end) fail('its comment block holds bytes after the last comment')
  return { at: from, end, vendorEnd, count, items }
}

const commentFound = (b: Uint8Array, list: Comments): Found =>
  list.items.map((s) => [s.id, decodeText(b.subarray(b.indexOf(0x3d, s.at + 4) + 1, s.end))])

// ── FLAC ───────────────────────────────────────────────────────────────

interface Block {
  type: number
  /** its header */
  at: number
  size: number
}
interface Flac {
  blocks: Block[]
  /** where the audio frames start */
  audio: number
  comment?: Block
  comments?: Comments
}

/**
 * A FLAC's metadata blocks, strictly (RFC 9639, 8): STREAMINFO first and once, no block past
 * the file or of type 127, at most one VORBIS_COMMENT, and an audio frame after the last
 */
function parseFlac(b: Uint8Array): Flac {
  const blocks: Block[] = []
  let at = 4
  for (let last = false; !last;) {
    if (at + 4 > b.length) fail('its metadata blocks run past the file')
    const type = b[at]! & 0x7f
    last = (b[at]! & 0x80) !== 0
    const size = (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!
    if (at + 4 + size > b.length) fail('a metadata block runs past the file')
    if (type === 127) fail('a metadata block has the invalid type 127')
    if (!blocks.length !== (type === 0) || (type === 0 && size !== 34))
      fail('its STREAMINFO block is missing, repeated or of the wrong size')
    blocks.push({ type, at, size })
    at += 4 + size
  }
  if (at < b.length && !(b[at] === 0xff && (b[at + 1]! & 0xfe) === 0xf8))
    fail('no audio frame follows its metadata')
  const found = blocks.filter((block) => block.type === 4)
  if (found.length > 1) fail('it has two VORBIS_COMMENT blocks')
  const comment = found[0]
  if (!comment) return { blocks, audio: at }
  const comments = commentList(b, comment.at + 4, comment.at + 4 + comment.size, false)
  return { blocks, audio: at, comment, comments }
}

/**
 * The FLAC with the changed tags' comments replaced inside its VORBIS_COMMENT block (the
 * vendor, the other comments and the other blocks as they were); a PADDING block gives or
 * takes the difference, so the audio stays where it was
 */
function retagFlac(b: Uint8Array, tags: ProjectMeta): Uint8Array {
  const flac = parseFlac(b)
  const list = flac.comments
  const plan = changedTags(toMeta(list ? commentFound(b, list) : [], 'vorbis'), tags, 'vorbis')
  if (!plan.size) return b
  const parts: Uint8Array[] = []
  let count = list?.count ?? 0
  const done = new Set<string>()
  const add = (id: string) => {
    done.add(id)
    for (const value of plan.get(id)!) parts.push(commentItem(id, value))
    count += plan.get(id)!.length
  }
  // the other comments as runs of bytes, never one by one
  let from = list ? list.vendorEnd + 4 : 0
  for (const item of list?.items ?? []) {
    if (!plan.has(item.id)) continue
    parts.push(b.subarray(from, item.at))
    from = item.end
    count--
    if (!done.has(item.id)) add(item.id)
  }
  if (list) parts.push(b.subarray(from, list.end))
  for (const id of plan.keys()) if (!done.has(id)) add(id)
  const vendor = list ? b.subarray(list.at, list.vendorEnd) : concat([le32(10), utf8('GladOffice')])
  const body = concat([vendor, le32(count), ...parts])
  if (body.length > FLAC_BLOCK_MAX)
    fail('its comment block would pass 16 MiB, the most a FLAC metadata block holds')
  const grow = flac.comment ? body.length - flac.comment.size : 4 + body.length
  const pad = flac.blocks.find((block) => block.type === 1)
  // the padding's new size; -1 when the whole block gives way
  let padSize = pad?.size ?? 0
  if (pad) {
    const left = pad.size - grow
    if (left >= 0 && left <= FLAC_BLOCK_MAX) padSize = left
    else if (left === -4) padSize = -1
  }
  const out: [type: number, body: Uint8Array][] = []
  for (const block of flac.blocks) {
    if (block === flac.comment) out.push([4, body])
    else if (block !== pad || padSize === pad.size)
      out.push([block.type, b.subarray(block.at + 4, block.at + 4 + block.size)])
    else if (padSize >= 0) out.push([1, new Uint8Array(padSize)])
    if (!flac.comment && block.type === 0) out.push([4, body])
  }
  const blocks = out.flatMap(([type, data], i) => [
    Uint8Array.of(
      type | (i === out.length - 1 ? 0x80 : 0),
      data.length >> 16,
      (data.length >> 8) & 0xff,
      data.length & 0xff,
    ),
    data,
  ])
  return concat([b.subarray(0, 4), ...blocks, b.subarray(flac.audio)])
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

/** an Ogg page, whole and with its checksum right */
function oggPage(b: Uint8Array, at: number): Page {
  if (at + 27 > b.length || ascii(b, at) !== 'OggS' || b[at + 4] !== 0)
    fail('an Ogg page is damaged or cut off')
  const count = b[at + 26]!
  const lacing = at + 27
  let size = 0
  for (let i = 0; i < count; i++) size += b[lacing + i] ?? 0
  const end = lacing + count + size
  if (end > b.length) fail('an Ogg page is cut off')
  const page = b.slice(at, end)
  page.fill(0, 22, 26)
  if (oggCrc(page) !== le(b, at + 22)) fail('an Ogg page checksum is wrong')
  return { flags: b[at + 5]!, serial: le(b, at + 14), lacing, count, data: lacing + count, end }
}

/** the comments of an Ogg Opus or Vorbis: its second packet, assembled across its pages */
function oggFound(b: Uint8Array): Found {
  const first = oggPage(b, 0)
  if (!(first.flags & 2)) fail('its first Ogg page begins no stream')
  const opus = ascii(b, first.data, 8) === 'OpusHead'
  if (!opus && ascii(b, first.data, 7) !== '\x01vorbis')
    fail('the tags of this Ogg codec are not read')
  const parts: Uint8Array[] = []
  let size = 0
  for (let at = first.end, n = 0, ended = false; !ended; n++) {
    const page = oggPage(b, at)
    if (page.serial !== first.serial) fail('the Ogg file holds more than one stream')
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
  const packet = concat(parts)
  const head = opus ? 'OpusTags' : '\x03vorbis'
  if (ascii(packet, 0, head.length) !== head) fail('its comment packet is missing')
  return commentFound(packet, commentList(packet, head.length, packet.length, true))
}

// ── ID3 ────────────────────────────────────────────────────────────────

/** an ID3v2.3 tag's date frames, read as one date */
const V23_DATE = ['TYER', 'TDAT', 'TIME']
const ID3_IDS = [...ownIds('id3'), ...V23_DATE]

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
function id3Value(id: string, body: Uint8Array): string | undefined {
  const enc = body[0] ?? 0xff
  if (enc > 3) fail(`its ${id} frame is empty or of an unknown text encoding`)
  if (id !== 'COMM')
    return id3Text(enc, body.subarray(1))
      .split('\0')
      .map((s) => s.trim())
      .filter(Boolean)
      .join('; ')
  // encoding, language, then the description and the text, a NUL (two when wide) between
  const rest = body.subarray(4)
  const wide = enc === 1 || enc === 2
  let at = 0
  while (at < rest.length && !(rest[at] === 0 && (!wide || rest[at + 1] === 0))) at += wide ? 2 : 1
  if (body.length < 4 || at >= rest.length) fail('its COMM frame is malformed')
  if (at) return undefined
  return id3Text(enc, rest.subarray(wide ? 2 : 1))
}

/** an ID3v2.3 year, day and month, hour and minute as one date (2026-12-24T18:30) */
function v23Date(parts: Record<string, string>): string | undefined {
  const [year, day, time] = V23_DATE.map((id) => parts[id] ?? '')
  if (!/^\d{4}$/.test(year!)) return undefined
  if (!/^\d{4}$/.test(day!)) return year
  const date = `${year}-${day!.slice(2)}-${day!.slice(0, 2)}`
  return /^\d{4}$/.test(time!) ? `${date}T${time!.slice(0, 2)}:${time!.slice(2)}` : date
}

const isMpegFrame = (b: Uint8Array) => b[0] === 0xff && (b[1]! & 0xe0) === 0xe0

/**
 * The ID3v2.3 or 2.4 tag at the start, strictly: no unsynchronisation, extended header or
 * unknown flag, synchsafe sizes, every frame whole, zeros after the frames, and none of our
 * frames compressed, encrypted or otherwise encoded. Without one, an ID3v1 or APE tag at
 * the end is not read.
 */
function id3Found(b: Uint8Array): Found {
  if (ascii(b, 0, 3) !== 'ID3') {
    if (b.length >= 128 && ascii(b, b.length - 128, 3) === 'TAG') fail('its ID3v1 tag is not read')
    if (new TextDecoder('latin1').decode(b.subarray(-200)).includes('APETAGEX'))
      fail('its APE tag is not read')
    return []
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
  const found: Found = []
  const dates: Record<string, string> = {}
  let at = 10
  while (at + 10 <= end && b[at] !== 0) {
    const id = ascii(b, at)
    if (!/^[A-Z0-9]{4}$/.test(id)) fail('an ID3 frame has a malformed id')
    const size = version === 4 ? synchsafe(b, at + 4, `its ${id} frame`) : be(b, at + 4)
    if (at + 10 + size > end) fail(`its ${id} frame runs past the tag`)
    if (ID3_IDS.includes(id)) {
      if (b[at + 9]! & (version === 4 ? 0x4f : 0xe0))
        fail(`its ${id} frame is compressed, encrypted or otherwise encoded`)
      const text = id3Value(id, b.subarray(at + 10, at + 10 + size))
      if (version === 3 && V23_DATE.includes(id)) dates[id] ??= text ?? ''
      else if (text !== undefined) found.push([id, text])
    }
    at += 10 + size
  }
  for (; at < end; at++) if (b[at]) fail('its ID3 tag holds bytes after its frames')
  const date = v23Date(dates)
  if (date) found.push(['TDRC', date])
  return found
}

// ── M4A ────────────────────────────────────────────────────────────────

/** an M4A's tags are not read: one that may hold some (a udta or meta box) is unreadable */
function m4aFound(b: Uint8Array): Found {
  for (let at = 0; at + 8 <= b.length;) {
    let size = be(b, at)
    const type = ascii(b, at + 4)
    if (size === 1) size = at + 16 <= b.length ? be(b, at + 8) * 2 ** 32 + be(b, at + 12) : 0
    else if (size === 0) size = b.length - at
    if (size < 8 || at + size > b.length) fail('an M4A box runs past the file')
    const inside = () => new TextDecoder('latin1').decode(b.subarray(at + 8, at + size))
    if (type === 'meta' || type === 'udta' || (type === 'moov' && /udta|meta|ilst/.test(inside())))
      fail('its M4A tags are not read')
    at += size
  }
  return []
}

// ── the file ───────────────────────────────────────────────────────────

/**
 * The project meta a sound file's own tags say (`{}` for none), or why they cannot be read
 * with certainty: a damaged or ambiguous tag, or a kind of tags this version does not read.
 */
export function readSoundTags(bytes: Uint8Array): SoundTagsRead {
  try {
    const head = ascii(bytes, 0)
    if (head === 'RIFF' || head === 'RF64' || head === 'BW64')
      return { meta: toMeta(wavFound(bytes, parseWav(bytes, false)), 'wav') }
    if (head === 'fLaC') {
      const list = parseFlac(bytes).comments
      return { meta: toMeta(list ? commentFound(bytes, list) : [], 'vorbis') }
    }
    if (head === 'OggS') return { meta: toMeta(oggFound(bytes), 'vorbis') }
    if (ascii(bytes, 0, 3) === 'ID3' || isMpegFrame(bytes))
      return { meta: toMeta(id3Found(bytes), 'id3') }
    if (ascii(bytes, 4) === 'ftyp') return { meta: toMeta(m4aFound(bytes), 'id3') }
    return fail('the tags of this file type are not read')
  } catch (err) {
    return { unreadable: err instanceof TagError ? err.message : 'its tags are damaged' }
  }
}

/** what an Info-only save of any other file is told */
const RETAG_REFUSED =
  "Info can't be written into this file type without encoding its sound again: save the project as .gladaudio, or export WAV or FLAC"

/**
 * The file with `tags` in place of its own and every other byte as it was (docs/spec/audio.md,
 * CLI and MCP): a WAV's LIST INFO items or a FLAC's comments of the fields that changed,
 * replaced in place. Refused, with the reason, for any other file and for a WAV or a FLAC it
 * cannot rewrite exactly (RF64, a damaged or ambiguous chunk or block, a comment block past
 * 16 MiB).
 */
export function retagSound(bytes: Uint8Array, tags: ProjectMeta): Retagged {
  const head = ascii(bytes, 0)
  const wav = head === 'RIFF' || head === 'RF64' || head === 'BW64'
  if (!wav && head !== 'fLaC') return { refused: RETAG_REFUSED }
  try {
    return { bytes: wav ? retagWav(bytes, tags) : retagFlac(bytes, tags) }
  } catch (err) {
    const why = err instanceof TagError ? err.message : 'it is damaged'
    return {
      refused: `the tags of this ${wav ? 'WAV' : 'FLAC'} cannot be rewritten exactly: ${why}`,
    }
  }
}
