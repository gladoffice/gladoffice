// SPDX-License-Identifier: Apache-2.0
/**
 * A project's `meta` written into a rendered sound file's own tags (docs/format/gladaudio.md,
 * The project): `LIST INFO` in a WAV, a `VORBIS_COMMENT` block in a FLAC, the comments of an
 * Ogg Opus's `OpusTags` packet and an ID3v2.4 tag before an MP3. Small writers of our own; a
 * file of another format (M4A) comes back as it was. DOM-free, loaded with the save.
 */
import { artistNames, authorNames, joinList } from '@gladoffice/gladformat/metadata'
import { oggCrc } from './encoders/ogg-mux'
import type { ProjectMeta } from './project-meta'

/** a project's `meta`: the common metadata, `album` and `date` (The project's tags) */
export type SoundTags = ProjectMeta

/** a format's tags in the order written: its tag id and the text, empty ones left out */
type Items = [id: string, value: string][]
export type Kind = 'wav' | 'vorbis' | 'id3'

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
}

/** The README's mapping (docs/format/README.md, In other formats) in each format's tag ids. */
function tagItems(meta: SoundTags, kind: Kind): Items {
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

const utf8 = (s: string) => new TextEncoder().encode(s)
export const ascii = (b: Uint8Array, at: number, n = 4) =>
  String.fromCharCode(...b.subarray(at, at + n))

export function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

/**
 * WAV: a `LIST` chunk of type `INFO` appended, the RIFF size grown; `kept`, whole subchunks
 * of another program's, first
 */
export function wavTags(wav: Uint8Array, tags: SoundTags, kept: Uint8Array[] = []): Uint8Array {
  const own = tagItems(tags, 'wav').map(([id, value]) => {
    const text = utf8(value)
    const size = text.length + 1
    const chunk = new Uint8Array(8 + size + (size % 2))
    chunk.set(utf8(id))
    new DataView(chunk.buffer).setUint32(4, size, true)
    chunk.set(text, 8)
    return chunk
  })
  const subchunks = [...kept, ...own]
  if (!subchunks.length) return wav
  const body = concat([utf8('INFO'), ...subchunks])
  const list = new Uint8Array(8 + body.length)
  list.set(utf8('LIST'))
  new DataView(list.buffer).setUint32(4, body.length, true)
  list.set(body, 8)
  const base = wav.length % 2 ? concat([wav, new Uint8Array(1)]) : wav
  const out = concat([base, list])
  if (ascii(out, 0) === 'RIFF') new DataView(out.buffer).setUint32(4, out.length - 8, true)
  return out
}

/**
 * the Vorbis comment structure (vendor, then `KEY=value` items), shared by FLAC and Opus;
 * `kept`, another program's items, first
 */
function vorbisComments(tags: SoundTags, kept: Uint8Array[] = []): Uint8Array {
  const vendor = utf8('GladOffice')
  const items = [...kept, ...tagItems(tags, 'vorbis').map(([id, value]) => utf8(`${id}=${value}`))]
  const u32 = (n: number) => {
    const b = new Uint8Array(4)
    new DataView(b.buffer).setUint32(0, n, true)
    return b
  }
  return concat([
    u32(vendor.length),
    vendor,
    u32(items.length),
    ...items.flatMap((i) => [u32(i.length), i]),
  ])
}

/**
 * FLAC: a VORBIS_COMMENT block right after STREAMINFO (an old one replaced; none when there
 * is nothing to write); `kept`, another program's comment items, first
 */
export function flacTags(flac: Uint8Array, tags: SoundTags, kept: Uint8Array[] = []): Uint8Array {
  const blocks: { type: number; body: Uint8Array }[] = []
  let at = 4
  for (;;) {
    if (at + 4 > flac.length) return flac
    const head = flac[at]!
    const size = (flac[at + 1]! << 16) | (flac[at + 2]! << 8) | flac[at + 3]!
    const type = head & 0x7f
    if (type !== 4) blocks.push({ type, body: flac.subarray(at + 4, at + 4 + size) })
    at += 4 + size
    if (head & 0x80) break
  }
  if (kept.length || tagItems(tags, 'vorbis').length)
    blocks.splice(1, 0, { type: 4, body: vorbisComments(tags, kept) })
  const parts = [flac.subarray(0, 4)]
  blocks.forEach((block, i) => {
    const head = new Uint8Array(4)
    head[0] = block.type | (i === blocks.length - 1 ? 0x80 : 0)
    head[1] = (block.body.length >> 16) & 0xff
    head[2] = (block.body.length >> 8) & 0xff
    head[3] = block.body.length & 0xff
    parts.push(head, block.body)
  })
  parts.push(flac.subarray(at))
  return concat(parts)
}

/** Ogg Opus: the second page, the `OpusTags` packet, written again with the comments */
function opusTags(ogg: Uint8Array, tags: SoundTags): Uint8Array {
  const pageEnd = (at: number) => {
    const count = ogg[at + 26]!
    let size = 0
    for (let i = 0; i < count; i++) size += ogg[at + 27 + i]!
    return at + 27 + count + size
  }
  if (ascii(ogg, 0) !== 'OggS') return ogg
  const second = pageEnd(0)
  if (ascii(ogg, second) !== 'OggS') return ogg
  const body = second + 27 + ogg[second + 26]!
  if (ascii(ogg, body, 8) !== 'OpusTags') return ogg
  const end = pageEnd(second)
  // the old packet must end on this page (its last lacing value under 255)
  if (ogg[second + 26 + ogg[second + 26]!] === 255) return ogg
  const packet = concat([utf8('OpusTags'), vorbisComments(tags)])
  if (packet.length >= 255 * 255) return ogg
  const laces = Array.from({ length: Math.floor(packet.length / 255) + 1 }, (_, i) =>
    Math.min(255, packet.length - i * 255),
  )
  const page = new Uint8Array(27 + laces.length + packet.length)
  page.set(ogg.subarray(second, second + 26))
  page[26] = laces.length
  page.set(laces, 27)
  page.set(packet, 27 + laces.length)
  const view = new DataView(page.buffer)
  view.setUint32(22, 0, true)
  view.setUint32(22, oggCrc(page), true)
  return concat([ogg.subarray(0, second), page, ogg.subarray(end)])
}

/** an ID3v2.4 frame of another program's, its flags and body as they were */
export type Id3Frame = { id: string; flags: Uint8Array; body: Uint8Array }

/**
 * ID3v2.4, UTF-8 text frames and a COMM, before the MP3 frames (no tag when there is nothing
 * to write); `kept`, another program's frames, first
 */
export function id3Tags(mp3: Uint8Array, tags: SoundTags, kept: Id3Frame[] = []): Uint8Array {
  const syncsafe = (n: number) =>
    Uint8Array.of((n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f)
  const frame = ({ id, flags, body }: Id3Frame) =>
    concat([utf8(id), syncsafe(body.length), flags, body])
  const own = tagItems(tags, 'id3').map(([id, value]) =>
    // encoding 3 (UTF-8); a comment has its language and an empty description first
    frame({
      id,
      flags: Uint8Array.of(0, 0),
      body:
        id === 'COMM'
          ? concat([Uint8Array.of(3), utf8('XXX'), Uint8Array.of(0), utf8(value)])
          : concat([Uint8Array.of(3), utf8(value)]),
    }),
  )
  const frames = [...kept.map(frame), ...own]
  const body = concat(frames)
  const header = concat([utf8('ID3'), Uint8Array.of(4, 0, 0), syncsafe(body.length)])
  // an ID3v2 tag the file has already goes: one tag, ours
  let start = 0
  if (ascii(mp3, 0, 3) === 'ID3')
    start = 10 + ((mp3[6]! << 21) | (mp3[7]! << 14) | (mp3[8]! << 7) | mp3[9]!)
  return frames.length ? concat([header, body, mp3.subarray(start)]) : mp3.subarray(start)
}

/** The sound file with the tags written in its own format's way; unchanged with no tag. */
export function withTags(bytes: Uint8Array, tags: SoundTags | undefined): Uint8Array {
  if (!tags || bytes.length < 12) return bytes
  const head = ascii(bytes, 0)
  const has = (kind: Kind) => tagItems(tags, kind).length > 0
  if ((head === 'RIFF' || head === 'RF64' || head === 'BW64') && ascii(bytes, 8) === 'WAVE')
    return has('wav') ? wavTags(bytes, tags) : bytes
  if (head === 'fLaC') return has('vorbis') ? flacTags(bytes, tags) : bytes
  if (head === 'OggS') return has('vorbis') ? opusTags(bytes, tags) : bytes
  if (ascii(bytes, 0, 3) === 'ID3' || (bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0))
    return has('id3') ? id3Tags(bytes, tags) : bytes
  return bytes
}
