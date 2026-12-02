// SPDX-License-Identifier: Apache-2.0
/**
 * A project's `meta` written into a rendered sound file's own tags (docs/format/gladaudio.md,
 * The project): `LIST INFO` in a WAV, a `VORBIS_COMMENT` block in a FLAC, the comments of an
 * Ogg Opus's `OpusTags` packet and an ID3v2.4 tag before an MP3. Small writers of our own; a
 * file of another format (M4A) comes back as it was. DOM-free, loaded with the save.
 */
import { oggCrc } from './encoders/ogg-mux'

export interface SoundTags {
  title?: string
  artist?: string
  album?: string
  date?: string
  comment?: string
}

const utf8 = (s: string) => new TextEncoder().encode(s)
const ascii = (b: Uint8Array, at: number, n = 4) => String.fromCharCode(...b.subarray(at, at + n))

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

const filled = (tags: SoundTags) =>
  (Object.entries(tags) as [keyof SoundTags, string | undefined][]).filter(
    (e): e is [keyof SoundTags, string] => !!e[1],
  )

/** WAV: a `LIST` chunk of type `INFO` appended (INAM, IART, IPRD, ICRD, ICMT), the RIFF size grown */
function wavTags(wav: Uint8Array, tags: SoundTags): Uint8Array {
  const ids: Record<keyof SoundTags, string> = {
    title: 'INAM',
    artist: 'IART',
    album: 'IPRD',
    date: 'ICRD',
    comment: 'ICMT',
  }
  const subchunks = filled(tags).map(([key, value]) => {
    const text = utf8(value)
    const size = text.length + 1
    const chunk = new Uint8Array(8 + size + (size % 2))
    chunk.set(utf8(ids[key]))
    new DataView(chunk.buffer).setUint32(4, size, true)
    chunk.set(text, 8)
    return chunk
  })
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

/** the Vorbis comment structure (vendor, then `KEY=value` items), shared by FLAC and Opus */
function vorbisComments(tags: SoundTags): Uint8Array {
  const names: Record<keyof SoundTags, string> = {
    title: 'TITLE',
    artist: 'ARTIST',
    album: 'ALBUM',
    date: 'DATE',
    comment: 'COMMENT',
  }
  const vendor = utf8('GladOffice')
  const items = filled(tags).map(([key, value]) => utf8(`${names[key]}=${value}`))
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

/** FLAC: a VORBIS_COMMENT block right after STREAMINFO (an old one replaced) */
function flacTags(flac: Uint8Array, tags: SoundTags): Uint8Array {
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
  blocks.splice(1, 0, { type: 4, body: vorbisComments(tags) })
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

/** ID3v2.4, UTF-8 text frames (TIT2, TPE1, TALB, TDRC, COMM), before the MP3 frames */
function id3Tags(mp3: Uint8Array, tags: SoundTags): Uint8Array {
  const ids: Record<keyof SoundTags, string> = {
    title: 'TIT2',
    artist: 'TPE1',
    album: 'TALB',
    date: 'TDRC',
    comment: 'COMM',
  }
  const syncsafe = (n: number) =>
    Uint8Array.of((n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f)
  const frames = filled(tags).map(([key, value]) => {
    // encoding 3 (UTF-8); a comment has its language and an empty description first
    const body =
      key === 'comment'
        ? concat([Uint8Array.of(3), utf8('XXX'), Uint8Array.of(0), utf8(value)])
        : concat([Uint8Array.of(3), utf8(value)])
    return concat([utf8(ids[key]), syncsafe(body.length), Uint8Array.of(0, 0), body])
  })
  const body = concat(frames)
  const header = concat([utf8('ID3'), Uint8Array.of(4, 0, 0), syncsafe(body.length)])
  // an ID3v2 tag the file has already goes: one tag, ours
  let start = 0
  if (ascii(mp3, 0, 3) === 'ID3')
    start = 10 + ((mp3[6]! << 21) | (mp3[7]! << 14) | (mp3[8]! << 7) | mp3[9]!)
  return concat([header, body, mp3.subarray(start)])
}

/** The sound file with the tags written in its own format's way; unchanged with no tag. */
export function withTags(bytes: Uint8Array, tags: SoundTags | undefined): Uint8Array {
  if (!tags || !filled(tags).length || bytes.length < 12) return bytes
  const head = ascii(bytes, 0)
  if ((head === 'RIFF' || head === 'RF64' || head === 'BW64') && ascii(bytes, 8) === 'WAVE')
    return wavTags(bytes, tags)
  if (head === 'fLaC') return flacTags(bytes, tags)
  if (head === 'OggS') return opusTags(bytes, tags)
  if (ascii(bytes, 0, 3) === 'ID3' || (bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0))
    return id3Tags(bytes, tags)
  return bytes
}
