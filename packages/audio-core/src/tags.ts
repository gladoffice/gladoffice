// SPDX-License-Identifier: Apache-2.0
/**
 * A project's `meta` written into a rendered sound file's own tags (docs/format/gladaudio.md,
 * The project): `LIST INFO` in a WAV, a `VORBIS_COMMENT` block in a FLAC, the comments of an
 * Ogg Opus's `OpusTags` packet and an ID3v2.4 tag before an MP3. Small writers of our own,
 * for the files our encoders have just written; a file of another format (M4A) comes back as
 * it was. DOM-free, loaded with the save.
 */
import { artistNames, authorNames, joinList } from '@gladoffice/gladformat/metadata'
import { oggCrc, oggPages } from './encoders/ogg-mux'
import type { ProjectMeta } from './project-meta'

/** a project's `meta`: the common metadata, `album` and `date` (The project's tags) */
export type SoundTags = ProjectMeta

/** a format's tags in the order written: its tag id and the text, empty ones left out */
type Items = [id: string, value: string][]
export type Kind = 'wav' | 'vorbis' | 'id3' | 'mp4'

/**
 * Each format's tag ids for title, artist, composer, lyricist, description, keywords, rights,
 * album and date ('' where it has none); Vorbis comments also have one LANGUAGE a tag.
 */
export const TAG_IDS: Record<Kind, readonly string[]> = {
  wav: ['INAM', 'IART', '', '', 'ICMT', 'IKEY', 'ICOP', 'IPRD', 'ICRD'],
  vorbis: [
    'TITLE',
    'ARTIST',
    'COMPOSER',
    'LYRICIST',
    'DESCRIPTION',
    '',
    'LICENSE',
    'ALBUM',
    'DATE',
  ],
  id3: ['TIT2', 'TPE1', 'TCOM', 'TEXT', 'COMM', '', 'TCOP', 'TALB', 'TDRC'],
  // read, never written
  mp4: ['©nam', '©ART', '©wrt', '', '©cmt', '', 'cprt', '©alb', '©day'],
}

/** The README's mapping (docs/format/README.md, In other formats) in each format's tag ids. */
export function tagItems(meta: SoundTags, kind: Kind): Items {
  const names = (role: 'composer' | 'lyricist') => joinList(authorNames(meta, role))
  const rights = meta.license || meta.licenseText
  const ids = TAG_IDS[kind]
  const values = [
    meta.title,
    joinList(artistNames(meta)),
    names('composer'),
    names('lyricist'),
    meta.description,
    joinList(meta.keywords ?? []),
    rights,
    meta.album,
    meta.date,
  ]
  const items: Items = []
  ids.forEach((id, i) => {
    const value = values[i]
    if (id && value) items.push([id, value])
    // one LANGUAGE comment a tag, after LICENSE
    if (kind === 'vorbis' && id === 'LICENSE')
      for (const tag of meta.language ?? []) items.push(['LANGUAGE', tag])
  })
  return items
}

export const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s)
export const ascii = (b: Uint8Array, at: number, n = 4): string =>
  String.fromCharCode(...b.subarray(at, at + n))
const le32 = (n: number): Uint8Array => {
  const b = new Uint8Array(4)
  new DataView(b.buffer).setUint32(0, n, true)
  return b
}

/**
 * A plain Uint8Array over the caller's bytes: a Node Buffer's `slice` shares memory, a plain
 * array's copies, so nothing here can write into the caller's file
 */
export const plainBytes = (b: Uint8Array): Uint8Array =>
  Object.getPrototypeOf(b) === Uint8Array.prototype
    ? b
    : new Uint8Array(b.buffer, b.byteOffset, b.byteLength)

export function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

/** a LIST INFO item: the id, the size, the text with its NUL, and a pad byte to an even size */
export function infoItem(id: string, value: string): Uint8Array {
  const text = utf8(value)
  const size = text.length + 1
  const item = new Uint8Array(8 + size + (size % 2))
  item.set(utf8(id))
  new DataView(item.buffer).setUint32(4, size, true)
  item.set(text, 8)
  return item
}

/** WAV (RIFF, RF64 or BW64): a `LIST INFO` chunk and `chunks` appended, the RIFF size grown */
function wavTags(wav: Uint8Array, tags: SoundTags, { items = [], chunks = [] }: Carried) {
  const body = concat([
    utf8('INFO'),
    ...tagItems(tags, 'wav').map(([id, v]) => infoItem(id, v)),
    ...items,
  ])
  const base = wav.length % 2 ? concat([wav, new Uint8Array(1)]) : wav
  const list = body.length > 4 ? [utf8('LIST'), le32(body.length), body] : []
  const out = concat([base, ...list, ...chunks])
  if (ascii(out, 0) === 'RIFF') new DataView(out.buffer).setUint32(4, out.length - 8, true)
  return out
}

/** a Vorbis comment item, its length first */
export const commentItem = (id: string, value: string): Uint8Array => {
  const text = utf8(`${id}=${value}`)
  return concat([le32(text.length), text])
}

/** the Vorbis comment structure (vendor, then `KEY=value` items), shared by FLAC and Opus */
function vorbisComments(tags: SoundTags, carried: readonly Uint8Array[]): Uint8Array {
  const vendor = utf8('GladOffice')
  const items = tagItems(tags, 'vorbis')
  return concat([
    le32(vendor.length),
    vendor,
    le32(items.length + carried.length),
    ...items.map(([id, value]) => commentItem(id, value)),
    ...carried,
  ])
}

/** the most a FLAC metadata block holds: its length has 24 bits (RFC 9639, 8.1) */
const FLAC_BLOCK_MAX = 0xffffff

/** the PADDING a FLAC export gets after its comments, so another tagger need not move audio */
const FLAC_PADDING = 8192

/** a FLAC metadata block: its type (RFC 9639, 8.1) and body */
export interface FlacBlock {
  type: number
  body: Uint8Array
}

/**
 * What a new encode carries from its source (docs/format/gladaudio.md, One save rule): a FLAC's
 * blocks, and `items` in the file's own kind of tags, each whole as written: a Vorbis comment
 * with its length, an ID3v2.4 frame, a LIST INFO item with its pad byte; `chunks`: a WAV's own
 */
export interface Carried {
  blocks?: readonly FlacBlock[]
  items?: readonly Uint8Array[]
  chunks?: readonly Uint8Array[]
}

/**
 * FLAC: a VORBIS_COMMENT block right after STREAMINFO, in place of the encoder's, the
 * blocks `carried` from the source after it, and a PADDING block when the file has none
 */
function flacTags(flac: Uint8Array, tags: SoundTags, carried: Carried): Uint8Array {
  const kept = carried.blocks ?? []
  const blocks: { type: number; body: Uint8Array }[] = []
  let at = 4
  for (;;) {
    if (at + 4 > flac.length) throw new Error('FLAC: the metadata blocks run past the file')
    const head = flac[at]!
    const size = (flac[at + 1]! << 16) | (flac[at + 2]! << 8) | flac[at + 3]!
    const type = head & 0x7f
    if (type !== 4) blocks.push({ type, body: flac.subarray(at + 4, at + 4 + size) })
    at += 4 + size
    if (head & 0x80) break
  }
  const comments = vorbisComments(tags, carried.items ?? [])
  if (comments.length > FLAC_BLOCK_MAX)
    throw new Error('FLAC: the tags pass 16 MiB, the most a metadata block holds')
  blocks.splice(1, 0, { type: 4, body: comments }, ...kept)
  if (!blocks.some((block) => block.type === 1))
    blocks.splice(2 + kept.length, 0, { type: 1, body: new Uint8Array(FLAC_PADDING) })
  const parts = [flac.subarray(0, 4)]
  blocks.forEach((block, i) => {
    const size = block.body.length
    const last = i === blocks.length - 1 ? 0x80 : 0
    parts.push(Uint8Array.of(block.type | last, size >> 16, (size >> 8) & 0xff, size & 0xff))
    parts.push(block.body)
  })
  parts.push(flac.subarray(at))
  return concat(parts)
}

/**
 * Ogg Opus as our muxer writes it (ogg-mux): the `OpusTags` packet, on pages of its own after
 * the first, written again with the comments, on as many pages as it needs; the pages after
 * it numbered on and their checksums made again
 */
function opusTags(ogg: Uint8Array, tags: SoundTags, items: readonly Uint8Array[]): Uint8Array {
  const page = (b: Uint8Array, at: number) => {
    if (at + 27 > b.length || ascii(b, at) !== 'OggS') throw new Error('Ogg: a page is cut off')
    const count = b[at + 26]!
    let size = 0
    for (let i = 0; i < count; i++) size += b[at + 27 + i]!
    return { end: at + 27 + count + size, last: count ? b[at + 26 + count]! : 255 }
  }
  const sequence = (b: Uint8Array, at: number) =>
    new DataView(b.buffer, b.byteOffset).getUint32(at + 18, true)
  const second = page(ogg, 0).end
  if (ascii(ogg, second + 27 + (ogg[second + 26] ?? 0), 8) !== 'OpusTags')
    throw new Error('Ogg: not an Opus stream as GladOffice writes it')
  // the old packet's pages: on to a page whose last lacing value is under 255
  let end = second
  let lastAt = second
  for (let done = false; !done;) {
    lastAt = end
    const p = page(ogg, end)
    end = p.end
    done = p.last < 255
  }
  const first = sequence(ogg, second)
  const serial = new DataView(ogg.buffer, ogg.byteOffset).getUint32(second + 14, true)
  const pages = oggPages(
    concat([utf8('OpusTags'), vorbisComments(tags, items)]),
    0,
    first,
    0,
    serial,
  )
  const shift = pages.length - (sequence(ogg, lastAt) - first + 1)
  // one new file; the pages after the packet numbered on in it, their checksums made again
  // (the caller's bytes, a Node Buffer too, are never written)
  const out = concat([ogg.subarray(0, second), ...pages, ogg.subarray(end)])
  const view = new DataView(out.buffer)
  for (let at = out.length - (ogg.length - end); shift && at < out.length;) {
    const next = page(out, at).end
    view.setUint32(at + 18, sequence(out, at) + shift, true)
    view.setUint32(at + 22, 0, true)
    view.setUint32(at + 22, oggCrc(out.subarray(at, next)), true)
    at = next
  }
  return out
}

/** an ID3v2.4 size: 28 bits, seven in each byte */
export const syncsafe = (n: number): Uint8Array =>
  Uint8Array.of((n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f)

/** an ID3v2.4 tag, UTF-8 text frames and a COMM, before the MP3 frames our encoder wrote */
function id3Tags(mp3: Uint8Array, tags: SoundTags, items: readonly Uint8Array[]): Uint8Array {
  if (ascii(mp3, 0, 3) === 'ID3') throw new Error('MP3: the file has an ID3 tag already')
  const frames = tagItems(tags, 'id3').map(([id, value]) => {
    // encoding 3 (UTF-8); a comment has its language and an empty description first
    const body =
      id === 'COMM'
        ? concat([Uint8Array.of(3), utf8('XXX'), Uint8Array.of(0), utf8(value)])
        : concat([Uint8Array.of(3), utf8(value)])
    return concat([utf8(id), syncsafe(body.length), Uint8Array.of(0, 0), body])
  })
  const body = concat([...frames, ...items])
  return concat([utf8('ID3'), Uint8Array.of(4, 0, 0), syncsafe(body.length), body, mp3])
}

/**
 * The sound file our encoders wrote, with the tags written in its own format's way; unchanged
 * with no tag, but a FLAC, which always gets a comment block and PADDING. A file it cannot
 * tag as asked throws, never comes back untagged. `carried`: the source's tags this version
 * does not map, written after ours in the file's own kind of tags, and a FLAC's blocks
 * (tags-file.ts, readSoundTags and flacCarried).
 */
export function withTags(
  given: Uint8Array,
  tags: SoundTags | undefined,
  carried: Carried = {},
): Uint8Array {
  if (given.length < 12) return given
  const bytes = plainBytes(given)
  const head = ascii(bytes, 0)
  // a FLAC always gets its comment block and PADDING, tags or not
  if (head === 'fLaC') return flacTags(bytes, tags ?? {}, carried)
  const items = carried.items ?? []
  if (!tags && !items.length && !carried.chunks?.length) return given
  const meta = tags ?? {}
  const has = (kind: Kind) => items.length > 0 || tagItems(meta, kind).length > 0
  if ((head === 'RIFF' || head === 'RF64' || head === 'BW64') && ascii(bytes, 8) === 'WAVE')
    return has('wav') || carried.chunks?.length ? wavTags(bytes, meta, carried) : bytes
  if (head === 'OggS') return has('vorbis') ? opusTags(bytes, meta, items) : bytes
  if (ascii(bytes, 0, 3) === 'ID3' || (bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0))
    return has('id3') ? id3Tags(bytes, meta, items) : bytes
  return bytes
}
