// SPDX-License-Identifier: Apache-2.0
/**
 * A sound file's own tags (docs/format/gladaudio.md, The project's tags): read back into a
 * document's `meta` when the file opens (`readSoundTags`), and written over the file's tags
 * without touching its sound (`retagSound`, a save that changes only the Info). WAV
 * `LIST INFO`, FLAC Vorbis comments and ID3v2.3 and 2.4 before an MP3 (and, read only, the
 * comments of an Ogg Opus or Vorbis), by the README's mapping; a tag of another program's is
 * kept. DOM-free; loaded only for a file with tags and for such a save.
 */
import {
  cut,
  isSpdxExpression,
  readMetadata,
  splitKeywords,
  splitNames,
  writableText,
} from '@gladoffice/gladformat/metadata'
import { LIMITS } from './project-fields'
import { cleanProjectMeta, type ProjectMeta } from './project-meta'
import {
  ascii,
  concat,
  flacTags,
  id3Tags,
  TAG_IDS,
  wavTags,
  type Id3Frame,
  type Kind,
} from './tags'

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
/** an ID3v2.3 tag's date frames, written again as TDRC */
const ID3V3_DATE = ['TYER', 'TDAT', 'TIME']

/** tags as found, in file order: the format's id and the text */
type Found = [id: string, value: string][]

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
const syncsafe = (b: Uint8Array, at: number) =>
  ((b[at]! & 0x7f) << 21) |
  ((b[at + 1]! & 0x7f) << 14) |
  ((b[at + 2]! & 0x7f) << 7) |
  (b[at + 3]! & 0x7f)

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
    const field = kind === 'id3' && id === 'TYER' ? 'date' : FIELDS[ids.indexOf(id)]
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

// ── WAV ────────────────────────────────────────────────────────────────

interface Chunk {
  id: string
  at: number
  /** past its body and its pad byte */
  end: number
}

/** a RIFF WAVE's chunks; undefined when one runs past the file (strict) or it is no RIFF */
function riffChunks(b: Uint8Array, strict: boolean): Chunk[] | undefined {
  if (b.length < 12 || ascii(b, 0) !== 'RIFF' || ascii(b, 8) !== 'WAVE') return undefined
  const out: Chunk[] = []
  for (let at = 12; at < b.length;) {
    const size = at + 8 <= b.length ? view(b).getUint32(at + 4, true) : -1
    if (size < 0 || at + 8 + size > b.length) {
      if (strict) return undefined
      break
    }
    const end = Math.min(b.length, at + 8 + size + (size & 1))
    out.push({ id: ascii(b, at), at, end })
    at = end
  }
  return out
}

const isInfo = (b: Uint8Array, c: Chunk) =>
  c.id === 'LIST' && c.end - c.at >= 12 && ascii(b, c.at + 8) === 'INFO'

/** a LIST INFO's subchunks: the id, the text and the whole subchunk with its pad byte */
function infoItems(
  b: Uint8Array,
  c: Chunk,
): { id: string; text: string; raw: Uint8Array }[] | undefined {
  const end = c.at + 8 + view(b).getUint32(c.at + 4, true)
  const out = []
  for (let at = c.at + 12; at + 8 <= end;) {
    const size = view(b).getUint32(at + 4, true)
    if (at + 8 + size > end) return undefined
    const body = b.subarray(at + 8, at + 8 + size)
    out.push({
      id: ascii(b, at),
      text: decodeText(untilNul(body)),
      raw: concat([b.subarray(at, at + 8 + size), new Uint8Array(size & 1)]),
    })
    at += 8 + size + (size & 1)
  }
  return out
}

function wavFound(b: Uint8Array): Found {
  const found: Found = []
  for (const c of riffChunks(b, false) ?? [])
    if (isInfo(b, c)) for (const item of infoItems(b, c) ?? []) found.push([item.id, item.text])
  return found
}

function retagWav(b: Uint8Array, tags: ProjectMeta): Uint8Array | undefined {
  const chunks = riffChunks(b, true)
  if (!chunks) return undefined
  const kept: Uint8Array[] = []
  const parts = [b.subarray(0, 12)]
  for (const c of chunks) {
    if (!isInfo(b, c)) {
      parts.push(b.subarray(c.at, c.end))
      continue
    }
    const items = infoItems(b, c)
    if (!items) return undefined
    for (const item of items) if (!TAG_IDS.wav.includes(item.id)) kept.push(item.raw)
  }
  const base = concat(parts)
  view(base).setUint32(4, base.length - 8, true)
  return wavTags(base, tags, kept)
}

// ── FLAC and Ogg (Vorbis comments) ─────────────────────────────────────

/** a Vorbis comment structure's items (`KEY=value`), or undefined when it is malformed */
function commentItems(b: Uint8Array): Uint8Array[] | undefined {
  if (b.length < 8) return undefined
  const v = view(b)
  let at = 4 + v.getUint32(0, true)
  if (at + 4 > b.length) return undefined
  const count = v.getUint32(at, true)
  at += 4
  const out: Uint8Array[] = []
  for (let i = 0; i < count; i++) {
    if (at + 4 > b.length) return undefined
    const n = v.getUint32(at, true)
    if (at + 4 + n > b.length) return undefined
    out.push(b.subarray(at + 4, at + 4 + n))
    at += 4 + n
  }
  return out
}

const comment = (item: Uint8Array): [string, string] => {
  const text = decodeText(item)
  const eq = text.indexOf('=')
  return eq < 0 ? [text.toUpperCase(), ''] : [text.slice(0, eq).toUpperCase(), text.slice(eq + 1)]
}
const OWN_COMMENTS = [...TAG_IDS.vorbis.filter(Boolean), 'LANGUAGE']

/** a FLAC's VORBIS_COMMENT bodies; undefined when its metadata blocks run past the file */
function flacComments(b: Uint8Array): Uint8Array[] | undefined {
  const out: Uint8Array[] = []
  for (let at = 4; ;) {
    if (at + 4 > b.length) return undefined
    const head = b[at]!
    const size = (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!
    if (at + 4 + size > b.length) return undefined
    if ((head & 0x7f) === 4) out.push(b.subarray(at + 4, at + 4 + size))
    at += 4 + size
    if (head & 0x80) return out
  }
}

function retagFlac(b: Uint8Array, tags: ProjectMeta): Uint8Array | undefined {
  const blocks = flacComments(b)
  if (!blocks) return undefined
  const kept: Uint8Array[] = []
  for (const block of blocks) {
    const items = commentItems(block)
    if (!items) return undefined
    kept.push(...items.filter((item) => !OWN_COMMENTS.includes(comment(item)[0])))
  }
  return flacTags(b, tags, kept)
}

/** an Ogg's second packet when it ends on the second page: OpusTags or a Vorbis comment header */
function oggComments(b: Uint8Array): Uint8Array | undefined {
  const pageEnd = (at: number) => {
    const count = b[at + 26]!
    let size = 0
    for (let i = 0; i < count; i++) size += b[at + 27 + i]!
    return at + 27 + count + size
  }
  const second = pageEnd(0)
  if (second + 27 > b.length || ascii(b, second) !== 'OggS') return undefined
  const count = b[second + 26]!
  if (!count || b[second + 26 + count] === 255) return undefined
  const body = b.subarray(second + 27 + count, Math.min(b.length, pageEnd(second)))
  if (ascii(body, 0, 8) === 'OpusTags') return body.subarray(8)
  if (ascii(body, 0, 7) === '\x03vorbis') return body.subarray(7)
  return undefined
}

// ── ID3 ────────────────────────────────────────────────────────────────

interface Id3 {
  version: 3 | 4
  frames: Id3Frame[]
}

/**
 * The ID3v2 tag at the start: null when there is none, undefined when this reader cannot
 * take it apart frame by frame (v2.2, unsynchronisation, an extended header or a footer, a
 * frame past the tag)
 */
function readId3(b: Uint8Array): Id3 | null | undefined {
  if (b.length < 10 || ascii(b, 0, 3) !== 'ID3') return null
  const version = b[3]
  if ((version !== 3 && version !== 4) || b[5]) return undefined
  const end = 10 + syncsafe(b, 6)
  if (end > b.length) return undefined
  const frames: Id3Frame[] = []
  for (let at = 10; at + 10 <= end && b[at];) {
    const id = ascii(b, at)
    if (!/^[A-Z0-9]{4}$/.test(id)) return undefined
    const size = version === 4 ? syncsafe(b, at + 4) : view(b).getUint32(at + 4, false)
    if (at + 10 + size > end) return undefined
    frames.push({
      id,
      flags: b.subarray(at + 8, at + 10),
      body: b.subarray(at + 10, at + 10 + size),
    })
    at += 10 + size
  }
  return { version, frames }
}

/** a frame whose body is stored as is (no compression, encryption or other format flag) */
const plain = (tag: Id3, f: Id3Frame) => (f.flags[1]! & (tag.version === 4 ? 0x4f : 0xe0)) === 0

/** ID3 text in its encoding byte's encoding (0 Latin-1, 1 UTF-16 with a BOM, 2 UTF-16BE, 3 UTF-8) */
function id3Text(enc: number, b: Uint8Array): string {
  if (enc === 3) return new TextDecoder('utf-8').decode(b)
  if (enc === 0) return new TextDecoder('latin1').decode(b)
  const be = enc === 2 || (b[0] === 0xfe && b[1] === 0xff)
  const bom = enc === 1 && ((b[0] === 0xfe && b[1] === 0xff) || (b[0] === 0xff && b[1] === 0xfe))
  return new TextDecoder(be ? 'utf-16be' : 'utf-16le', { ignoreBOM: true }).decode(
    b.subarray(bom ? 2 : 0, b.length - (b.length & 1)),
  )
}
/** a text frame's values, the NULs between them made "; " */
const textFrame = (body: Uint8Array) =>
  id3Text(body[0]!, body.subarray(1))
    .split('\0')
    .map((s) => s.trim())
    .filter(Boolean)
    .join('; ')

/** a COMM frame's description and text, after its encoding and language */
function commFrame(body: Uint8Array): { description: string; text: string } | undefined {
  const enc = body[0]!
  const rest = body.subarray(4)
  const wide = enc === 1 || enc === 2
  let at = 0
  while (at < rest.length && !(rest[at] === 0 && (!wide || rest[at + 1] === 0))) at += wide ? 2 : 1
  if (at >= rest.length) return undefined
  return {
    description: id3Text(enc, rest.subarray(0, at)),
    text: id3Text(enc, rest.subarray(at + (wide ? 2 : 1))),
  }
}

/** a frame this module writes, so a retag replaces it */
const ownFrame = (tag: Id3, f: Id3Frame) =>
  f.id === 'COMM'
    ? commFrame(f.body)?.description === ''
    : TAG_IDS.id3.includes(f.id) || (tag.version === 3 && ID3V3_DATE.includes(f.id))

function id3Found(b: Uint8Array): Found {
  const tag = readId3(b)
  if (!tag) return []
  const found: Found = []
  for (const f of tag.frames) {
    if (!plain(tag, f) || !f.body.length) continue
    if (f.id === 'COMM') {
      const c = commFrame(f.body)
      if (c?.description === '') found.push([f.id, c.text])
    } else if (f.id[0] === 'T') found.push([f.id, textFrame(f.body)])
  }
  return found
}

const isMpegFrame = (b: Uint8Array) => b[0] === 0xff && (b[1]! & 0xe0) === 0xe0

function retagMp3(b: Uint8Array, tags: ProjectMeta): Uint8Array | undefined {
  const tag = readId3(b)
  if (tag === undefined || (tag === null && !isMpegFrame(b))) return undefined
  const kept: Id3Frame[] = []
  for (const f of tag?.frames ?? []) {
    if (ownFrame(tag!, f)) continue
    if (tag!.version === 4) kept.push(f)
    // ID3v2.3's status flags sit one bit higher; a format flag changes the body: refused
    else if (f.flags[1]) return undefined
    else kept.push({ ...f, flags: Uint8Array.of((f.flags[0]! >> 1) & 0x70, 0) })
  }
  return id3Tags(b, tags, kept)
}

// ── the file ───────────────────────────────────────────────────────────

/** The project meta a sound file's own tags say; `{}` for none, another format or a damaged tag. */
export function readSoundTags(bytes: Uint8Array): ProjectMeta {
  try {
    if (bytes.length < 12) return {}
    const head = ascii(bytes, 0)
    if (head === 'RIFF') return toMeta(wavFound(bytes), 'wav')
    if (head === 'fLaC') {
      const items = (flacComments(bytes) ?? []).flatMap((block) => commentItems(block) ?? [])
      return toMeta(items.map(comment), 'vorbis')
    }
    if (head === 'OggS') {
      const packet = oggComments(bytes)
      return toMeta((packet ? (commentItems(packet) ?? []) : []).map(comment), 'vorbis')
    }
    return toMeta(id3Found(bytes), 'id3')
  } catch {
    return {}
  }
}

/**
 * The file with `tags` in place of its own and every other byte as it was: the sound, a WAV's
 * other chunks, a FLAC's other blocks and the tags of other programs (docs/spec/audio.md, CLI
 * and MCP). Undefined for a file it cannot rewrite that way: another format (RF64, Ogg, M4A),
 * a damaged chunk or block, or an ID3 tag it cannot take apart.
 */
export function retagSound(bytes: Uint8Array, tags: ProjectMeta): Uint8Array | undefined {
  if (bytes.length < 12) return undefined
  const head = ascii(bytes, 0)
  if (head === 'RIFF') return retagWav(bytes, tags)
  if (head === 'fLaC') return retagFlac(bytes, tags)
  if (ascii(bytes, 0, 3) === 'ID3' || isMpegFrame(bytes)) return retagMp3(bytes, tags)
  return undefined
}
