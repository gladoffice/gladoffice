// SPDX-License-Identifier: Apache-2.0
/**
 * Every writer of a sound file with Info (docs/format/gladaudio.md, One save rule): which
 * fields each format holds (`SOUND_INFO_FIELDS`, `heldAuthors`), whether a save keeps the
 * opened file's bytes or encodes (`saveRoute`), and the one write with its read-back
 * (`writeSoundInfo`). Used by the Audio and Music editors, the CLI and MCP. DOM-free.
 */
import type { Author } from '@gladoffice/gladformat/metadata'
import type { ProjectMeta } from './project-meta'
import { withTags } from './tags'
import { GROUPS, groupValue, isMpegFrame, readSoundTags, retagSound, type Field } from './tags-file'

/** an Info write refused: nothing is written; `message` says why */
export class InfoNotWritten extends Error {}

/** the sound file kinds a writer tells apart by their bytes */
export type SoundKind = 'wav' | 'flac' | 'ogg' | 'mp3' | 'm4a'

/**
 * The Info fields each sound file kind can hold (docs/format/gladaudio.md, Which fields each
 * format holds): one table for every writer. Two limits go with it: every format has one
 * rights tag, so a licence and a licence text together keep the licence; which authors a
 * format holds is `heldAuthors`.
 */
export const SOUND_INFO_FIELDS: Record<SoundKind, readonly Field[]> = {
  wav: ['title', 'authors', 'description', 'keywords', 'license', 'licenseText', 'album', 'date'],
  flac: ['title', 'authors', 'description', 'license', 'licenseText', 'album', 'date', 'language'],
  ogg: ['title', 'authors', 'description', 'license', 'licenseText', 'album', 'date', 'language'],
  mp3: ['title', 'authors', 'description', 'license', 'licenseText', 'album', 'date'],
  m4a: [],
}

const ascii = (b: Uint8Array, at: number, n = 4) => String.fromCharCode(...b.subarray(at, at + n))

/** the kind of a sound file by its bytes, or undefined (it then holds no Info) */
export function soundKind(b: Uint8Array): SoundKind | undefined {
  const head = ascii(b, 0)
  if (head === 'RIFF' || head === 'RF64' || head === 'BW64') return 'wav'
  if (head === 'fLaC') return 'flac'
  if (head === 'OggS') return 'ogg'
  if (ascii(b, 0, 3) === 'ID3' || isMpegFrame(b))
    return soundEncoding(b) === 'aac' ? undefined : 'mp3'
  if (ascii(b, 4) === 'ftyp') return 'm4a'
  return undefined
}

/** the roles a format with artist, composer and lyricist tags holds */
const ROLE_TAGS: readonly string[] = ['artist', 'composer', 'lyricist']

/**
 * The one mapping of authors into a format (the writer writes these, the read-back expects
 * them): structured, in the order given (the file's own order when it was read from one), each
 * with the role it reads back with; the read-back compares each role's names in order
 * (tags-file.ts, groupValue), the same ordering the in-place writer keeps. A WAV has one name
 * tag: the artists (an author without a role is one), else every author, all read back as
 * artists. MP3, FLAC and Ogg have an artist, a composer and a lyricist tag. Every credit it
 * cannot hold exactly is `dropped`, named: another role, a second entry of a name, a WAV's
 * non-artists beside artists, and a name the tag reader would read otherwise (one with the
 * list separator `;`, or with spaces around it).
 */
export function heldAuthors(
  authors: readonly Author[],
  kind: SoundKind | undefined,
): { held: Author[]; dropped: string[] } {
  const roleOf = (a: Author): string => (!a.role || a.role === 'author' ? 'artist' : a.role)
  const named = (a: Author) => `${a.name} (${roleOf(a)})`
  if (!(kind ? SOUND_INFO_FIELDS[kind] : []).includes('authors'))
    return { held: [], dropped: authors.map(named) }
  const artists = authors.some((a) => roleOf(a) === 'artist')
  const seen = new Set<string>()
  const held: Author[] = []
  const dropped: string[] = []
  for (const a of authors) {
    const role = roleOf(a)
    const holds =
      a.name !== '' &&
      a.name.trim() === a.name &&
      !a.name.includes(';') &&
      !seen.has(a.name) &&
      (kind === 'wav' ? !artists || role === 'artist' : ROLE_TAGS.includes(role))
    if (!holds) {
      dropped.push(named(a))
      continue
    }
    seen.add(a.name)
    held.push({ name: a.name, role: kind === 'wav' ? 'artist' : role })
    // a WAV without artists names every author, each role but the artist's lost
    if (kind === 'wav' && role !== 'artist') dropped.push(`the ${role} role of ${a.name}`)
  }
  return { held, dropped }
}

/**
 * `meta` cut to what a file of this kind holds, and what is left out, named: a field the kind
 * has no tag for, a licence text beside a licence, the authors `heldAuthors` leaves out
 */
function holdable(
  meta: ProjectMeta,
  kind: SoundKind | undefined,
): { kept: ProjectMeta; dropped: string[] } {
  const fields = kind ? SOUND_INFO_FIELDS[kind] : []
  const kept: Record<string, unknown> = {}
  const dropped: string[] = []
  for (const [field, value] of Object.entries(meta)) {
    if (value === undefined) continue
    if (field === 'authors') {
      const authors = heldAuthors(value as Author[], kind)
      if (authors.held.length) kept.authors = authors.held
      if (authors.dropped.length) dropped.push(`authors: ${authors.dropped.join(', ')}`)
    } else if (
      !fields.includes(field as Field) ||
      (field === 'licenseText' && meta.license !== undefined)
    )
      dropped.push(field)
    else kept[field] = value
  }
  return { kept: kept as ProjectMeta, dropped }
}

/**
 * Where a writer puts the Info. `keep`: the bytes are the opened file's own, retagged (the
 * sound is not encoded again); else they are a new encode, tagged. `toSource`: the
 * destination is the opened file itself, so every field must fit, checked before anything is
 * written; into another file what the format cannot hold is left out and named.
 */
export interface InfoWrite {
  keep: boolean
  toSource: boolean
}

/** the fields `meta` asks for that a file of this kind cannot hold (empty: all fit) */
export const unfit = (meta: ProjectMeta, kind: SoundKind | undefined): string[] =>
  holdable(meta, kind).dropped

/** the fields of `kept` that `out` does not read back as asked */
function missedFields(out: Uint8Array, kept: ProjectMeta): Field[] {
  const read = readSoundTags(out)
  return GROUPS.filter(
    ([group]) =>
      group.some((f) => kept[f] !== undefined) &&
      (read.unreadable !== undefined || groupValue(read.meta, group) !== groupValue(kept, group)),
  ).flatMap(([group]) => group.filter((f) => kept[f] !== undefined))
}

/**
 * The one write of Info into a sound file. Into another file nothing refuses: the fields its
 * format cannot hold, and any that would not read back as asked (a keyword with the list
 * separator, a title past what a tag takes), are left out and named in `dropped` (the
 * editor's note, the CLI's and MCP's `info_dropped` warning, a live save's or export's
 * `infoDropped`). Into the source itself (`toSource`) every field must fit and read back:
 * else InfoNotWritten names them, and nothing may be written. `keep` without room in place
 * (a FLAC without padding) is InfoNotWritten too: the caller encodes instead.
 */
export function writeSoundInfo(
  bytes: Uint8Array,
  meta: ProjectMeta,
  { keep, toSource }: InfoWrite,
): { bytes: Uint8Array; dropped: string[] } {
  const { kept, dropped } = holdable(meta, soundKind(bytes))
  const refuse = (fields: string[]) =>
    new InfoNotWritten(`its tags cannot hold ${fields.join('; ')} as asked, so nothing was written`)
  if (toSource && dropped.length) throw refuse(dropped)
  const write = (tags: ProjectMeta) => {
    if (!keep) return Object.keys(tags).length ? withTags(bytes, tags) : bytes
    const done = retagSound(bytes, tags)
    if ('refused' in done) throw new InfoNotWritten(done.refused)
    return done.bytes
  }
  const out = write(kept)
  const missed = Object.keys(kept).length ? missedFields(out, kept) : []
  if (!missed.length) return { bytes: out, dropped }
  if (toSource) throw refuse(missed)
  const fewer: Record<string, unknown> = { ...kept }
  for (const field of missed) delete fewer[field]
  const again = write(fewer as ProjectMeta)
  if (missedFields(again, fewer as ProjectMeta).length) throw refuse(missed)
  return { bytes: again, dropped: [...dropped, ...missed] }
}

/**
 * Why `meta` cannot be written into this opened file in place, or undefined: the editor's
 * check of an Info edit, so the edit is refused at once rather than at Save. Its first call
 * accounts for the whole file (a FLAC's every frame), once per file.
 */
export function infoFault(bytes: Uint8Array, meta: ProjectMeta): string | undefined {
  try {
    writeSoundInfo(bytes, meta, { keep: true, toSource: true })
    return undefined
  } catch (err) {
    if (err instanceof InfoNotWritten) return err.message
    throw err
  }
}

/** a writer of an encoding: encodeAudio's format and options, or the editor's WebCodecs one */
export interface EncodingWriter {
  format: 'wav' | 'flac' | 'mp3' | 'opus' | 'm4a'
  bits?: 16 | 24
  float?: 32 | 64
}

/**
 * The closed table of sound encodings told apart by their bytes (`soundEncoding`; docs/
 * format/gladaudio.md, One save rule): each with the exact extensions a file of it takes and
 * its writer. An encoding without a writer is never encoded again: a save that would must go
 * to another format. Opus and M4A are written by the editors (WebCodecs), not the CLI.
 */
export const ENCODINGS = {
  'wav-pcm8': { name: '8-bit WAV', extensions: ['wav'] },
  'wav-pcm16': { name: '16-bit WAV', extensions: ['wav'], writer: { format: 'wav', bits: 16 } },
  'wav-pcm24': { name: '24-bit WAV', extensions: ['wav'], writer: { format: 'wav', bits: 24 } },
  'wav-pcm32': { name: '32-bit integer WAV', extensions: ['wav'] },
  'wav-float32': {
    name: '32-bit float WAV',
    extensions: ['wav'],
    writer: { format: 'wav', float: 32 },
  },
  'wav-float64': {
    name: '64-bit float WAV',
    extensions: ['wav'],
    writer: { format: 'wav', float: 64 },
  },
  flac16: { name: '16-bit FLAC', extensions: ['flac'], writer: { format: 'flac', bits: 16 } },
  flac24: { name: '24-bit FLAC', extensions: ['flac'], writer: { format: 'flac', bits: 24 } },
  mp3: { name: 'MP3', extensions: ['mp3'], writer: { format: 'mp3' } },
  aac: { name: 'AAC (ADTS)', extensions: ['aac'] },
  m4a: { name: 'M4A', extensions: ['m4a'], writer: { format: 'm4a' } },
  opus: { name: 'Ogg Opus', extensions: ['opus', 'ogg'], writer: { format: 'opus' } },
  vorbis: { name: 'Ogg Vorbis', extensions: ['ogg', 'oga'] },
} as const satisfies Record<
  string,
  { name: string; extensions: readonly string[]; writer?: EncodingWriter }
>

export type EncodingId = keyof typeof ENCODINGS

/** an encoding's writer, or undefined: it is never encoded again */
export const writerOf = (id: EncodingId | undefined): EncodingWriter | undefined =>
  id && 'writer' in ENCODINGS[id] ? (ENCODINGS[id] as { writer: EncodingWriter }).writer : undefined

/** whether a file of this encoding may be named with this extension (an exact match) */
export const takesExtension = (id: EncodingId, ext: string): boolean =>
  (ENCODINGS[id].extensions as readonly string[]).includes(ext.toLowerCase())

/**
 * A sound file's encoding by its bytes, from the closed table (`ENCODINGS`), or undefined
 * for one it does not know (a FLAC of another depth or behind an ID3 tag, a WAV of another
 * coding, any other file): such a file is never encoded again.
 */
export function soundEncoding(b: Uint8Array): EncodingId | undefined {
  const head = ascii(b, 0)
  if (head === 'RIFF' || head === 'RF64' || head === 'BW64') {
    const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
    for (let at = 12; at + 8 <= b.length;) {
      const size = view.getUint32(at + 4, true)
      if (ascii(b, at) === 'fmt ' && at + 24 <= b.length) {
        let format = view.getUint16(at + 8, true)
        if (format === 0xfffe && size >= 40 && at + 34 <= b.length)
          format = view.getUint16(at + 32, true)
        const id = `wav-${format === 3 ? 'float' : format === 1 ? 'pcm' : '?'}${view.getUint16(at + 22, true)}`
        return id in ENCODINGS ? (id as EncodingId) : undefined
      }
      at += 8 + size + (size & 1)
    }
    return undefined
  }
  if (head === 'fLaC') {
    if (b.length < 42) return undefined
    // STREAMINFO: bits per sample - 1 in 5 bits at byte 20 (low bit) and 21 (high 4)
    const id = `flac${(((b[20]! & 1) << 4) | (b[21]! >> 4)) + 1}`
    return id in ENCODINGS ? (id as EncodingId) : undefined
  }
  if (head === 'OggS')
    return ascii(b, 28, 8) === 'OpusHead'
      ? 'opus'
      : ascii(b, 29, 6) === 'vorbis' && b[28] === 1
        ? 'vorbis'
        : undefined
  if (ascii(b, 4) === 'ftyp') return 'm4a'
  // MPEG audio: layer bits 00 is AAC in ADTS, any other layer MPEG audio (MP3); an ID3 tag
  // says nothing of what follows it
  let at = 0
  if (ascii(b, 0, 3) === 'ID3' && b.length >= 10)
    at =
      10 +
      (((b[6]! & 0x7f) << 21) | ((b[7]! & 0x7f) << 14) | ((b[8]! & 0x7f) << 7) | (b[9]! & 0x7f)) +
      (b[5]! & 0x10 ? 10 : 0)
  if (!isMpegFrame(b, at)) return undefined
  return (b[at + 1]! & 0x06) === 0 ? 'aac' : 'mp3'
}

/**
 * The one destination rule (docs/format/gladaudio.md, One save rule): a save keeps the
 * opened file's bytes (retagged when the Info changed) only when no sound-changing op ran
 * since it was opened or saved, no encoding option was given (a bit depth, a bitrate) and
 * its actual encoding, sniffed from its bytes, is the destination's. Everything else
 * encodes; without an option, into the source's own encoding (`faithful`), so a float WAV
 * stays float and a FLAC keeps its depth.
 */
export function saveRoute(o: {
  soundEdited: boolean
  explicit: boolean
  source: EncodingId | undefined
  destination: EncodingId | undefined
}): 'keep' | 'encode' {
  return !o.soundEdited && !o.explicit && o.source !== undefined && o.source === o.destination
    ? 'keep'
    : 'encode'
}
