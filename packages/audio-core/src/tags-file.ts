// SPDX-License-Identifier: Apache-2.0
/**
 * A sound file's own tags (docs/format/gladaudio.md, The project's tags; docs/spec/audio.md,
 * Tags). `readSoundTags` reads them back into a document's `meta` when the file opens, and
 * strictly: WAV `LIST INFO`, FLAC Vorbis comments, the comment packet of an Ogg Opus or
 * Vorbis (assembled across pages) and an ID3v2.3 or 2.4 tag before an MP3. A damaged or
 * ambiguous tag, or a file whose kind of tags this version does not read, is reported
 * unreadable, never as no tags. `soundInfo` adds which files take Info at all: only a WAV or
 * a FLAC, where `retagSound` writes it in place: the tags of the fields that changed are
 * replaced, the sound never moves and every other byte stays as it was, or the write is
 * refused with the reason. `infoFault` is that refusal as an op's check, so the editor, a
 * live tab, the CLI and MCP refuse the same Info. Never writes into the caller's bytes.
 * DOM-free.
 */
import {
  artistNames,
  cut,
  isSpdxExpression,
  readMetadata,
  splitKeywords,
  splitNames,
  writableText,
} from '@gladoffice/gladformat/metadata'
import { oggCrc } from './encoders/ogg-mux'
import { flacFramesEnd } from './flac-decode'
import { LIMITS } from './project-fields'
import { cleanProjectMeta, type ProjectMeta } from './project-meta'
import {
  ascii,
  commentItem,
  concat,
  FLAC_BLOCK_MAX,
  infoItem,
  le32,
  plainBytes,
  TAG_IDS,
  tagItems,
  utf8,
  withTags,
  type Kind,
} from './tags'
import { wavLayout } from './wav'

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

// ── what changed, and whether it reads back ────────────────────────────

type Field = keyof ProjectMeta
/** the meta's fields in groups, each with the TAG_IDS slots that hold it (-1: LANGUAGE) */
const GROUPS: [fields: Field[], slots: number[]][] = [
  [['title'], [0]],
  [['authors'], [1, 2, 3]],
  [['description'], [4]],
  [['keywords'], [5]],
  [['license', 'licenseText'], [6]],
  [['album'], [7]],
  [['date'], [8]],
  [['language'], [-1]],
  [['source'], []],
]
const groupIds = (slots: number[], kind: Kind) =>
  slots
    .map((slot) => (slot < 0 ? (kind === 'vorbis' ? 'LANGUAGE' : '') : TAG_IDS[kind][slot]!))
    .filter(Boolean)

/**
 * a group's values to compare; an author without a role reads back as the artist, and the
 * authors in any order (each role has its own tag, read back tag by tag)
 */
function groupValue(meta: ProjectMeta, fields: Field[]): string {
  return JSON.stringify(
    fields.map((field) =>
      field === 'authors'
        ? meta.authors
            ?.map((a) => `${!a.role || a.role === 'author' ? 'artist' : a.role}:${a.name}`)
            .sort()
        : meta[field],
    ),
  )
}

/**
 * What a rewrite replaces: the fields whose values changed, and each tag id of theirs with
 * its new values (none: its tags go). An unchanged field keeps the file's own tags, even
 * those the reader cut or left out; a changed one replaces all its ids (all name tags when
 * the authors change, so a role change never loses the author).
 */
function changes(before: ProjectMeta, after: ProjectMeta, kind: Kind) {
  const fields: Field[] = []
  const ids = new Map<string, string[]>()
  const now = new Map<string, string[]>()
  for (const [id, value] of tagItems(after, kind)) now.set(id, [...(now.get(id) ?? []), value])
  for (const [group, slots] of GROUPS) {
    if (groupValue(before, group) === groupValue(after, group)) continue
    fields.push(...group)
    for (const id of groupIds(slots, kind)) ids.set(id, now.get(id) ?? [])
  }
  return { fields, ids }
}

/**
 * The file's rewrite read back: refused unless it reads, and every changed field as asked
 * (a field its format has no tag for, an author role it cannot hold, a licence and a licence
 * text together: named)
 */
function checkReadBack(out: Uint8Array, after: ProjectMeta, fields: Field[]): void {
  const read = readSoundTags(out)
  if (read.unreadable !== undefined) fail(`the result would not read back (${read.unreadable})`)
  const missed = GROUPS.filter(
    ([group]) =>
      group.some((f) => fields.includes(f)) &&
      groupValue(read.meta!, group) !== groupValue(after, group),
  ).flatMap(([group]) => group.filter((f) => after[f] !== undefined || read.meta![f] !== undefined))
  if (missed.length)
    fail(`its tags cannot hold ${missed.join(', ')} as asked, so nothing was written`)
}

// ── WAV ────────────────────────────────────────────────────────────────

const WAV_IDS = [...TAG_IDS.wav.filter(Boolean)]

interface Wav {
  chunks: Span[]
  info?: { chunk: Span; items: Span[] }
}

/**
 * A RIFF WAVE's chunks and its one LIST INFO, strictly: the RIFF size is the file's and every
 * chunk whole with its pad byte; an RF64 or BW64 WAV, a damaged LIST INFO or two fail
 */
/**
 * the top-level chunks a WAV may have to be read and written: the sound's, our tags', our
 * labels' (`cue ` and `LIST adtl`) and filler; anything else (an `id3 ` or `bext` chunk,
 * another LIST) may hold tags or sound this version does not know
 */
const WAV_CHUNKS = ['fmt ', 'fact', 'data', 'LIST', 'cue ', 'JUNK', 'PAD ']

function parseWav(b: Uint8Array): Wav {
  const head = ascii(b, 0)
  if (head === 'RF64' || head === 'BW64')
    fail(`it is an ${head} WAV, whose tags this version does not read or write`)
  if (b.length < 12 || head !== 'RIFF' || ascii(b, 8) !== 'WAVE') fail('it is no RIFF WAVE')
  if (8 + le(b, 4) !== b.length) fail('its RIFF size does not match the file')
  const chunks: Span[] = []
  let info: Wav['info']
  for (let at = 12; at < b.length;) {
    if (at + 8 > b.length) fail('a chunk header is cut off')
    const id = ascii(b, at)
    const size = le(b, at + 4)
    const body = at + 8 + size
    if (id === 'LIST' && size < 4) fail('a LIST chunk is too short to name its type')
    const list = id === 'LIST' ? ascii(b, at + 8) : ''
    const name = list ? `LIST ${list}` : id
    if (!WAV_CHUNKS.includes(id) || (list && list !== 'INFO' && list !== 'adtl'))
      fail(`it has a ${name.trim()} chunk, whose tags or layout this version does not read`)
    if (body + (size & 1) > b.length) fail(`its ${name.trim()} chunk runs past the file`)
    const chunk = { id, at, end: body + (size & 1) }
    chunks.push(chunk)
    if (list === 'INFO') {
      if (info) fail('it has two LIST INFO chunks')
      info = { chunk, items: infoItems(b, at + 12, body, chunk.end) }
    }
    at = chunk.end
  }
  if (chunks.filter((c) => c.id === 'data').length !== 1) fail('it has no data chunk or two')
  return { chunks, ...(info ? { info } : {}) }
}

/**
 * a LIST INFO's items, each whole up to the list's end; an odd last one's pad byte may be
 * the chunk's own, after the list (up to `chunkEnd`), and is kept with it
 */
function infoItems(b: Uint8Array, from: number, end: number, chunkEnd: number): Span[] {
  const items: Span[] = []
  for (let at = from; at < end;) {
    if (at + 8 > end) fail('an item of its LIST INFO is cut off')
    const size = le(b, at + 4)
    const body = at + 8 + size
    if (body > end) fail('an item of its LIST INFO runs past the list')
    items.push({ id: ascii(b, at), at, end: Math.min(chunkEnd, body + (size & 1)) })
    at = Math.min(end, body + (size & 1))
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

/** a JUNK chunk `n` bytes long in all (n even, at least 8), its body zeros */
const junk = (n: number) => concat([utf8('JUNK'), le32(n - 8), new Uint8Array(n - 8)])

/**
 * The WAV with the changed fields' LIST INFO items replaced. The samples never move: a LIST
 * after the `data` chunk is rewritten in place; one before it keeps its size, with JUNK for
 * what it no longer needs, or becomes JUNK of its own size and the new LIST ends the file.
 */
function retagWav(b: Uint8Array, tags: ProjectMeta): Uint8Array {
  const wav = parseWav(b)
  const { fields, ids } = changes(toMeta(wavFound(b, wav), 'wav'), tags, 'wav')
  if (!fields.length) return b
  const items: Uint8Array[] = [utf8('INFO')]
  const done = new Set<string>()
  const add = (id: string) => {
    done.add(id)
    for (const value of ids.get(id)!) items.push(infoItem(id, value))
  }
  for (const item of wav.info?.items ?? []) {
    // another item as it was, its own pad byte included (one that had none gets a zero)
    if (!ids.has(item.id)) {
      items.push(b.subarray(item.at, item.end))
      if ((item.end - item.at) & 1) items.push(new Uint8Array(1))
    } else if (!done.has(item.id)) add(item.id)
  }
  for (const id of ids.keys()) if (!done.has(id)) add(id)
  const body = concat(items)
  const list = body.length > 4 ? concat([utf8('LIST'), le32(body.length), body]) : body.subarray(4)
  const info = wav.info?.chunk
  const data = wav.chunks.findIndex((c) => c.id === 'data')
  let here = [list]
  let tail: Uint8Array | undefined
  if (info && data >= 0 && wav.chunks.indexOf(info) < data) {
    const room = info.end - info.at
    if (room - list.length >= 8) here = [list, junk(room - list.length)]
    else if (room !== list.length) {
      here = [junk(room)]
      tail = list
    }
  } else if (!info) tail = list
  const parts = [b.subarray(0, 12)]
  for (const c of wav.chunks) parts.push(...(c === info ? here : [b.subarray(c.at, c.end)]))
  if (tail) parts.push(tail)
  const out = concat(parts)
  if (out.length - 8 > 0xffffffff) fail('the file would pass 4 GiB, the most a RIFF holds')
  new DataView(out.buffer).setUint32(4, out.length - 8, true)
  checkReadBack(out, tags, fields)
  return out
}

// ── Vorbis comments (FLAC and Ogg) ─────────────────────────────────────

const VORBIS_IDS = [...TAG_IDS.vorbis.filter(Boolean), 'LANGUAGE']

interface Comments {
  /** where the structure starts, its vendor string's length first */
  at: number
  end: number
  vendorEnd: number
  count: number
  /** past the last comment */
  stop: number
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
  decodeUtf8(b.subarray(from + 4, vendorEnd))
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
    // every comment, ours or not, is UTF-8 (RFC 9639, 8.6)
    decodeUtf8(b.subarray(eq + 1, stop))
    if (eq - at - 4 <= 11) {
      const id = ascii(b, at + 4, eq - at - 4).toUpperCase()
      if (VORBIS_IDS.includes(id)) items.push({ id, at, end: stop })
    }
    at = stop
  }
  if (!trailing && at !== end) fail('its comment block holds bytes after the last comment')
  return { at: from, end, vendorEnd, count, stop: at, items }
}

const commentFound = (b: Uint8Array, list: Comments): Found =>
  list.items.map((s) => [s.id, decodeUtf8(b.subarray(b.indexOf(0x3d, s.at + 4) + 1, s.end))])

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
 * the file or of type 127, at most one VORBIS_COMMENT (the audio after them is checked whole: `wholeFile`)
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
  const found = blocks.filter((block) => block.type === 4)
  if (found.length > 1) fail('it has two VORBIS_COMMENT blocks')
  const comment = found[0]
  if (!comment) return { blocks, audio: at }
  const comments = commentList(b, comment.at + 4, comment.at + 4 + comment.size, false)
  return { blocks, audio: at, comment, comments }
}

/**
 * The PADDING blocks' new sizes so the metadata grows by `grow` bytes in all and the audio
 * stays where it was: each gives what it has, an emptied one may go (4 bytes more), a
 * shrink is shared by the kept blocks with room; null when they cannot take it exactly
 */
function fitPadding(pads: Block[], grow: number): Map<Block, number> | null {
  const sizes = new Map(pads.map((p) => [p, p.size]))
  if (!pads.length) return grow === 0 ? sizes : null
  let left = grow
  for (const p of pads) {
    const take = Math.max(0, Math.min(p.size, left))
    sizes.set(p, p.size - take)
    left -= take
  }
  // still short: emptied blocks go, 4 header bytes each
  for (const p of pads) {
    if (left <= 0) break
    if (sizes.get(p) === 0) {
      sizes.set(p, -1)
      left -= 4
    }
  }
  // a shrink, or a block's header freed more than needed: the kept blocks with room take it
  for (const p of pads) {
    const size = sizes.get(p)!
    if (left >= 0 || size < 0) continue
    const give = Math.min(-left, FLAC_BLOCK_MAX - size)
    sizes.set(p, size + give)
    left += give
  }
  return left === 0 && [...sizes.values()].every((n) => n <= FLAC_BLOCK_MAX) ? sizes : null
}

/**
 * The FLAC with the changed fields' comments replaced inside its VORBIS_COMMENT block (the
 * vendor, the other comments and the other blocks as they were); its PADDING blocks give or
 * take the difference, so the audio never moves, or the rewrite is refused
 */
function retagFlac(b: Uint8Array, tags: ProjectMeta): Uint8Array {
  const flac = parseFlac(b)
  const list = flac.comments
  const before = toMeta(list ? commentFound(b, list) : [], 'vorbis')
  const { fields, ids } = changes(before, tags, 'vorbis')
  if (!fields.length) return b
  const parts: Uint8Array[] = []
  let count = list?.count ?? 0
  const done = new Set<string>()
  const add = (id: string) => {
    done.add(id)
    for (const value of ids.get(id)!) parts.push(commentItem(id, value))
    count += ids.get(id)!.length
  }
  // the other comments as runs of bytes, never one by one
  let from = list ? list.vendorEnd + 4 : 0
  for (const item of list?.items ?? []) {
    if (!ids.has(item.id)) continue
    parts.push(b.subarray(from, item.at))
    from = item.end
    count--
    if (!done.has(item.id)) add(item.id)
  }
  if (list) parts.push(b.subarray(from, list.end))
  for (const id of ids.keys()) if (!done.has(id)) add(id)
  const vendor = list ? b.subarray(list.at, list.vendorEnd) : concat([le32(10), utf8('GladOffice')])
  const body = concat([vendor, le32(count), ...parts])
  if (body.length > FLAC_BLOCK_MAX)
    fail('its comment block would pass 16 MiB, the most a FLAC metadata block holds')
  const grow = flac.comment ? body.length - flac.comment.size : 4 + body.length
  const pads = flac.blocks.filter((block) => block.type === 1)
  const sizes = fitPadding(pads, grow)
  // no PADDING to take a shrink of 4 bytes or more: a new block after the others does
  const added = !sizes && !pads.length && grow <= -4 ? new Uint8Array(-grow - 4) : undefined
  if (!sizes && !added)
    fail('its PADDING has no room for the new tags, and the audio would have to move')
  const out: [type: number, body: Uint8Array][] = []
  for (const block of flac.blocks) {
    const size = sizes?.get(block)
    if (block === flac.comment) out.push([4, body])
    else if (size === undefined || size === block.size)
      out.push([block.type, b.subarray(block.at + 4, block.at + 4 + block.size)])
    else if (size >= 0) out.push([1, new Uint8Array(size)])
    if (!flac.comment && block.type === 0) out.push([4, body])
  }
  if (added) out.push([1, added])
  const blocks = out.flatMap(([type, data], i) => [
    Uint8Array.of(
      type | (i === out.length - 1 ? 0x80 : 0),
      data.length >> 16,
      (data.length >> 8) & 0xff,
      data.length & 0xff,
    ),
    data,
  ])
  const result = concat([b.subarray(0, 4), ...blocks, b.subarray(flac.audio)])
  checkReadBack(result, tags, fields)
  return result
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
function oggFound(b: Uint8Array): Found {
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
  return commentFound(packet, list)
}

// ── ID3 ────────────────────────────────────────────────────────────────

/** an ID3v2.3 tag's date frames, read as one date */
const V23_DATE = ['TYER', 'TDAT', 'TIME']
const ID3_IDS = [...TAG_IDS.id3.filter(Boolean), ...V23_DATE]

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

/** an ID3v2.3 year, day and month, hour and minute as one date (2026-12-24T18:30) */
function v23Date(parts: Record<string, string>): string | undefined {
  const [year, day, time] = V23_DATE.map((id) => parts[id] ?? '')
  if (!/^\d{4}$/.test(year!)) return undefined
  if (!/^\d{4}$/.test(day!)) return year
  const date = `${year}-${day!.slice(2)}-${day!.slice(0, 2)}`
  return /^\d{4}$/.test(time!) ? `${date}T${time!.slice(0, 2)}:${time!.slice(2)}` : date
}

const isMpegFrame = (b: Uint8Array, at = 0) => b[at] === 0xff && (b[at + 1]! & 0xe0) === 0xe0

/**
 * The ID3v2.3 or 2.4 tag at the start, strictly: no unsynchronisation, extended header or
 * unknown flag, synchsafe sizes, every frame whole, zeros after the frames, a footer where
 * the header says, MPEG audio after it, and none of our frames compressed, encrypted or
 * otherwise encoded. Without one, an ID3v1 or APE tag at the end is not read.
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
  let audio = end
  if (flags & 0x10) {
    if (ascii(b, end, 3) !== '3DI') fail('its ID3 footer is missing')
    audio += 10
  }
  while (audio < b.length && b[audio] === 0) audio++
  if (audio < b.length && !isMpegFrame(b, audio))
    fail('its ID3 tag is followed by something other than MPEG audio')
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
export function readSoundTags(given: Uint8Array): SoundTagsRead {
  const bytes = plainBytes(given)
  try {
    const head = ascii(bytes, 0)
    if (head === 'RIFF' || head === 'RF64' || head === 'BW64')
      return { meta: toMeta(wavFound(bytes, parseWav(bytes)), 'wav') }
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

/** what an Info edit of any file but a WAV or a FLAC is told */
const RETAG_REFUSED =
  "Info can't be written into this file type without encoding its sound again: export it as WAV or FLAC, or save it as a .gladaudio project, and edit the Info there"

/** a sound file's Info: its meta, and why it cannot be edited (unreadable, or no WAV or FLAC) */
export interface SoundInfo {
  meta: ProjectMeta
  locked?: string
}

/**
 * what is known of the bytes given: null when the whole file is accounted for, else why not
 * (soundInfo, then every retagSound of the same bytes, decode the audio once)
 */
const accounted = new WeakMap<Uint8Array, string | null>()

/**
 * Throws unless a WAV's or a FLAC's whole file is accounted for: the decoder accepts its
 * audio (wavLayout, every FLAC frame with its CRCs) and nothing trails the last chunk or frame
 * (a WAV's RIFF size is its length: parseWav). Zero padding or an ID3v1 tag after a FLAC's
 * frames is such a trailer: a rewrite would keep a title there the Info no longer shows.
 */
function wholeFile(given: Uint8Array, bytes: Uint8Array, wav: boolean): void {
  let why = accounted.get(given)
  if (why === undefined) {
    why = null
    try {
      if (wav) wavLayout(bytes)
      else if (flacFramesEnd(bytes) < bytes.length)
        why =
          'bytes follow its last audio frame (an ID3v1 tag or another trailer), which this version does not read'
    } catch (err) {
      why = `its audio does not decode (${err instanceof Error ? err.message : String(err)})`
    }
    accounted.set(given, why)
  }
  if (why !== null) fail(why)
}

const uncertain = (why: string) =>
  `this sound file's tags could not be read with certainty (${why}), so its Info is not edited: an edit would write over them. Export it as WAV or FLAC, or save it as a .gladaudio project, and edit the Info there`

/** A sound file's Info as a document opens it (docs/spec/audio.md, Tags). */
export function soundInfo(given: Uint8Array): SoundInfo {
  const read = readSoundTags(given)
  if (read.unreadable !== undefined) return { meta: {}, locked: uncertain(read.unreadable) }
  // only a WAV's and a FLAC's tags are read with certainty, and only when the whole file is
  // accounted for; any other file's are shown as read, never checked, and locked (review r7)
  const bytes = plainBytes(given)
  const head = ascii(bytes, 0)
  if (head !== 'RIFF' && head !== 'fLaC')
    return { meta: read.meta, locked: `its tags are shown as read, not checked. ${RETAG_REFUSED}` }
  try {
    wholeFile(given, bytes, head === 'RIFF')
  } catch (err) {
    return { meta: {}, locked: uncertain(err instanceof TagError ? err.message : 'it is damaged') }
  }
  return { meta: read.meta }
}

/**
 * The file with `tags` in place of its own and every other byte as it was (docs/format/
 * gladaudio.md, The project's tags): a WAV's LIST INFO items or a FLAC's comments of the
 * fields that changed, replaced; the samples never move. Refused, with the reason, for any
 * other file, for a WAV or a FLAC not accounted for to its last byte or that it cannot
 * rewrite exactly (RF64, a damaged or ambiguous chunk or block, no room in a FLAC's padding,
 * a comment block past 16 MiB) and when a field would not read back as asked.
 */
export function retagSound(given: Uint8Array, tags: ProjectMeta): Retagged {
  const bytes = plainBytes(given)
  const head = ascii(bytes, 0)
  const wav = head === 'RIFF' || head === 'RF64' || head === 'BW64'
  if (!wav && head !== 'fLaC') return { refused: RETAG_REFUSED }
  try {
    const out = wav ? retagWav(bytes, tags) : retagFlac(bytes, tags)
    wholeFile(given, bytes, wav)
    return { bytes: out }
  } catch (err) {
    const why = err instanceof TagError ? err.message : 'it is damaged'
    return {
      refused: `the tags of this ${wav ? 'WAV' : 'FLAC'} cannot be rewritten exactly: ${why}`,
    }
  }
}

/** Why `tags` cannot be written into this sound file in place, or undefined (an op's check). */
export function infoFault(bytes: Uint8Array, tags: ProjectMeta): string | undefined {
  const out = retagSound(bytes, tags)
  return 'refused' in out ? out.refused : undefined
}

/** an Info write refused: nothing is written; `message` says why */
export class InfoNotWritten extends Error {}

/** the sound file kinds a writer tells apart by their bytes */
export type SoundKind = 'wav' | 'flac' | 'ogg' | 'mp3' | 'm4a'

/**
 * The Info fields each sound file kind can hold (docs/format/gladaudio.md, Which fields each
 * format holds): one table for every writer. Two limits go with it: every format has one
 * rights tag, so a licence and a licence text together keep the licence; a WAV has one name
 * tag (IART), so it keeps every author's name but no role.
 */
export const SOUND_INFO_FIELDS: Record<SoundKind, readonly Field[]> = {
  wav: ['title', 'authors', 'description', 'keywords', 'license', 'licenseText', 'album', 'date'],
  flac: ['title', 'authors', 'description', 'license', 'licenseText', 'album', 'date', 'language'],
  ogg: ['title', 'authors', 'description', 'license', 'licenseText', 'album', 'date', 'language'],
  mp3: ['title', 'authors', 'description', 'license', 'licenseText', 'album', 'date'],
  m4a: [],
}

/** the kind of a sound file by its bytes, or undefined (it then holds no Info) */
function soundKind(b: Uint8Array): SoundKind | undefined {
  const head = ascii(b, 0)
  if (head === 'RIFF' || head === 'RF64' || head === 'BW64') return 'wav'
  if (head === 'fLaC') return 'flac'
  if (head === 'OggS') return 'ogg'
  if (ascii(b, 0, 3) === 'ID3' || isMpegFrame(b)) return 'mp3'
  if (ascii(b, 4) === 'ftyp') return 'm4a'
  return undefined
}

/**
 * `meta` cut to what a file of this kind holds (SOUND_INFO_FIELDS), and the fields left out,
 * named: a field the kind has no tag for, a licence text beside a licence, a WAV's author roles
 */
function holdable(meta: ProjectMeta, kind: SoundKind | undefined) {
  const fields = kind ? SOUND_INFO_FIELDS[kind] : []
  const kept: Record<string, unknown> = {}
  const dropped: string[] = []
  for (const [field, value] of Object.entries(meta)) {
    if (value === undefined) continue
    if (!fields.includes(field as Field) || (field === 'licenseText' && meta.license !== undefined))
      dropped.push(field)
    else kept[field] = value
  }
  // a WAV's one name tag takes the artists, else every author (the README's mapping), all
  // read back as artists: the other authors and the roles are named
  const authors = meta.authors
  if (
    kind === 'wav' &&
    authors?.some((a) => a.role && a.role !== 'author' && a.role !== 'artist')
  ) {
    const names = artistNames(meta)
    kept.authors = names.map((name) => ({ name, role: 'artist' }))
    const lost = authors.filter((a) => !names.includes(a.name)).map((a) => a.name)
    dropped.push(lost.length ? `authors (${lost.join(', ')})` : 'author roles')
  }
  return { kept: kept as ProjectMeta, dropped }
}

/**
 * Where a writer puts the Info: `source`, into the opened file itself (its own bytes through
 * retagSound; every field must fit, else refused); `copy`, the opened file's bytes retagged
 * into another file; `encoded`, a new encode tagged.
 */
export type InfoWrite = 'source' | 'copy' | 'encoded'

/**
 * Every writer of a sound file with Info (docs/format/gladaudio.md, One save rule). Into
 * another file (`copy`, `encoded`) the fields its kind cannot hold are left out and named in
 * `dropped` (the editor's note, the CLI's and MCP's warning), never a refusal. The result is
 * read back and every non-empty field it was given to hold must be in it as asked; else
 * InfoNotWritten names the fields (real loss), and nothing may be written.
 */
export function writeSoundInfo(
  bytes: Uint8Array,
  meta: ProjectMeta,
  how: InfoWrite,
): { bytes: Uint8Array; dropped: string[] } {
  const { kept, dropped } =
    how === 'source' ? { kept: meta, dropped: [] } : holdable(meta, soundKind(bytes))
  let out: Uint8Array
  if (how !== 'encoded') {
    const done = retagSound(bytes, kept)
    if ('refused' in done) throw new InfoNotWritten(done.refused)
    out = done.bytes
  } else out = Object.keys(kept).length ? withTags(bytes, kept) : bytes
  if (!Object.keys(kept).length) return { bytes: out, dropped }
  const read = readSoundTags(out)
  const missed = GROUPS.filter(
    ([group]) =>
      group.some((f) => kept[f] !== undefined) &&
      (read.unreadable !== undefined || groupValue(read.meta, group) !== groupValue(kept, group)),
  ).flatMap(([group]) => group.filter((f) => kept[f] !== undefined))
  if (missed.length)
    throw new InfoNotWritten(
      `its tags cannot hold ${missed.join(', ')} as asked, so nothing was written`,
    )
  return { bytes: out, dropped }
}
