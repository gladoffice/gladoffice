// SPDX-License-Identifier: Apache-2.0
/**
 * Every writer of a sound file with Info (docs/format/gladaudio.md, One save rule): which
 * fields each format holds (`SOUND_INFO_FIELDS`, `heldAuthors`), whether a save keeps the
 * opened file's bytes or encodes (`planSave`), and the one write of Info into a new encode
 * (`writeSoundInfo`). Info is written only with the whole file, never into an existing one
 * (owner decision, 2026-12-07). Used by the Audio and Music editors, the CLI and MCP. DOM-free.
 */
import type { Author } from '@gladoffice/gladformat/metadata'
import type { ProjectMeta } from './project-meta'
import { channelMask, maskComment, soundFrames, withChannelMask } from './channel-mask'
import { chapterComments, chapterFrames, type Marked } from './chapters'
import type { AudioDoc } from './model'
import { MASK_COMMENT } from './speakers'
import { plainBytes, withTags } from './tags'
import { sniffCodec } from './sniff'
import {
  CUE_SHEET,
  flacCarried,
  GROUPS,
  groupValue,
  isMpegFrame,
  readBackOf,
  readSoundTags,
  tagLoss,
  type Field,
} from './tags-file'
import { blockNames, projectTags, writtenTags, type TextTags } from './text-tags'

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
  // MPEG audio is MP3 only by its exact layer bits (an MP2 or an ADTS AAC holds no Info here)
  if (ascii(b, 0, 3) === 'ID3' || isMpegFrame(b))
    return soundEncoding(b) === 'mp3' ? 'mp3' : undefined
  if (ascii(b, 4) === 'ftyp') return 'm4a'
  return undefined
}

/** the roles a format with artist, composer and lyricist tags holds */
const ROLE_TAGS: readonly string[] = ['artist', 'composer', 'lyricist']

/** an author's role as the tags read it back (none or 'author': an artist), and its name */
const roleOf = (a: Author): string => (!a.role || a.role === 'author' ? 'artist' : a.role)
const named = (a: Author) => `${a.name} (${roleOf(a)})`

/**
 * The one mapping of authors into a format (the writer writes these, the read-back expects
 * them): structured, in the order given (the file's own order when it was read from one), each
 * with the role it reads back with; each role's names compare in order (tags-file.ts,
 * groupValue). A WAV has one name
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

/** the kind of tags each sound file kind is written with (tags.ts) */
const TAG_KIND = { wav: 'wav', flac: 'vorbis', ogg: 'vorbis', mp3: 'id3' } as const

/**
 * The one filter of Info before any write (docs/format/gladaudio.md, One save rule): `meta`
 * cut to what a file of this kind holds exactly, and what is left out, named. Left out: a
 * field the kind has no tag for, a licence text beside a licence, the authors `heldAuthors`
 * leaves out, and a field the tag reader would read back otherwise (`readBackOf`: a keyword
 * with the list separator, spaces around a value, a value past the reader's limit). The
 * writers only ever get `kept`, so a field never makes them refuse.
 */
export function fitFields(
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
  const tags = kind && kind !== 'm4a' ? TAG_KIND[kind] : undefined
  if (tags) {
    const read = readBackOf(kept as ProjectMeta, tags)
    for (const group of GROUPS) {
      const asked = group.filter((f) => kept[f] !== undefined)
      if (!asked.length || groupValue(read, group) === groupValue(kept as ProjectMeta, group))
        continue
      for (const field of asked) delete kept[field]
      dropped.push(...asked)
    }
  }
  return { kept: kept as ProjectMeta, dropped }
}

/** whether two Infos say the same, field by field as the tags compare them (groupValue) */
export const sameInfo = (a: ProjectMeta, b: ProjectMeta): boolean =>
  GROUPS.every((group) => groupValue(a, group) === groupValue(b, group))

/**
 * The fields of a document's Info that a file's Info (`held`, read back from it) does not
 * hold as the document has them, field by field and author by author (review r13), named as
 * `fitFields` names them: what a save handing back that file reports dropped
 */
export function unheld(meta: ProjectMeta, held: ProjectMeta): string[] {
  const out: string[] = []
  for (const [field, value] of Object.entries(meta)) {
    if (value === undefined) continue
    if (field === 'authors') {
      // each held credit answers one asked for: a credit asked twice and held once is named
      const left = [...(held.authors ?? [])]
      const lacking = (value as Author[]).filter((a) => {
        const at = left.findIndex((h) => h.name === a.name && roleOf(h) === roleOf(a))
        if (at >= 0) left.splice(at, 1)
        return at < 0
      })
      if (lacking.length) out.push(`authors: ${lacking.map(named).join(', ')}`)
    } else if (JSON.stringify(value) !== JSON.stringify(held[field as keyof ProjectMeta]))
      out.push(field)
  }
  return out
}

/** the fields `meta` asks for that a file of this kind cannot hold exactly (empty: all fit) */
export const unfit = (meta: ProjectMeta, kind: SoundKind | undefined): string[] =>
  fitFields(meta, kind).dropped

const cannotHold = (fields: string[]) =>
  `its tags cannot hold ${fields.join('; ')} as asked, so nothing was written`

/**
 * `source`: the file written from; `from`: the document mixed; `marked`: the document whose labels
 * are the file's chapters (a WAV's cue points are written before, wav-labels.ts)
 */
export interface HowWritten {
  toSource: boolean
  source?: Uint8Array
  from?: Pick<AudioDoc, 'channelCount' | 'sampleRate' | 'moved'> & { speakers?: number | undefined }
  marked?: Marked
  /** a project's (text-tags.ts), for a file without a `source` whose own are carried */
  tags?: TextTags
}

/**
 * The one write of Info, into a sound file just encoded. The fields are filtered once
 * (`fitFields`): into another file what does not fit is left out and named in `dropped` (the
 * editor's note, the CLI's and MCP's `info_dropped` warning, a live save's or export's
 * `infoDropped`); into the source itself (`toSource`) every field must fit, else
 * InfoNotWritten names them before anything is written. `source`: the opened file the sound
 * came from; a FLAC written from a FLAC carries its pictures (cover art), cue sheet and
 * application blocks, a WAV from a WAV its own chunks, and a file with the source's kind of tags its tags we do not
 * map, byte for byte (any other file its text tags, by name); a WAV or a FLAC keeps the channel layout. The tags not carried or not read
 * are named in `dropped`, and what a lossy format's mix leaves out of `from`. `held`: the Info the file written holds, what a document records as saved.
 */
export function writeSoundInfo(
  bytes: Uint8Array,
  meta: ProjectMeta,
  { toSource, source, from, marked, tags }: HowWritten,
): { bytes: Uint8Array; dropped: string[]; held: ProjectMeta } {
  const kind = soundKind(bytes)
  const { kept, dropped } = fitFields(meta, kind)
  // the source's tags we do not map go into a file with the same kind of tags as they are, into
  // any other by name, as a project's do; what does not fit is named (One save rule)
  const read = source ? readSoundTags(source) : undefined
  const same = kind && kind !== 'm4a' && read?.kept?.kind === TAG_KIND[kind]
  const items = same ? [...read.kept!.items] : []
  let chunks = same ? read.kept!.chunks : []
  if (same) dropped.push(...read.lost!, ...(kind === 'flac' ? [] : blockNames(source!)))
  else {
    const named = source ? projectTags(source) : { tags, left: [] }
    const written = writtenTags(named.tags ?? {}, kind ?? '')
    items.push(...written.items)
    dropped.push(...named.left, ...written.left)
  }
  // a lossy file saved into itself was mixed down when it was made
  if (from && !toSource && kind && !LOSSLESS.includes(kind)) {
    if (from.channelCount > 2) dropped.push(`${from.channelCount} channels`)
    if (from.sampleRate > 48000) dropped.push(`${from.sampleRate} Hz`)
  }
  if (kind === 'wav' || kind === 'flac') {
    const at = read?.kept?.ids.indexOf(MASK_COMMENT) ?? -1
    const comment = at < 0 ? '' : ascii(read!.kept!.items[at]!, 5 + MASK_COMMENT.length, 10)
    // a project has no one file behind it: its sounds' own say
    const mask = source ? channelMask(source, bytes, comment) : (from?.speakers ?? 0)
    if (mask && kind === 'wav') {
      bytes = withChannelMask(bytes, mask)
      if (comment) dropped.splice(dropped.indexOf(MASK_COMMENT), 1)
    } else if (mask && !same) items.push(maskComment(mask))
  }
  if (toSource && dropped.length) throw new InfoNotWritten(cannotHold(dropped))
  // the places in the sound, which its edits moved: what has none now is left out and named, but
  // never a refusal
  if (marked) {
    const chapters = read?.chapters ?? []
    const { frames, left } = chapterFrames(marked, kind === 'mp3' ? chapters : [])
    if (kind === 'mp3') items.push(...frames)
    else if (kind === 'flac' || kind === 'ogg') items.push(...chapterComments(marked))
    else if (kind !== 'wav' && marked.labels.length) dropped.push('labels')
    const unkept = kind === 'mp3' ? left : chapters.flatMap((c) => c.more ?? [])
    const names = new Set(unkept.map((frame) => `CHAP ${ascii(frame, 0)}`))
    dropped.push(...[...names].filter((name) => !dropped.includes(name)))
  }
  let blocks = source && kind === 'flac' ? flacCarried(source) : []
  if (
    (chunks.length || blocks.length) &&
    (soundFrames(plainBytes(source!)) !== soundFrames(bytes) || from?.moved)
  ) {
    // loops and a cue sheet would name other places of the sound
    const isLoops = (c: Uint8Array) => ascii(c, 0) === 'smpl'
    if (chunks.some(isLoops)) dropped.push('smpl')
    chunks = chunks.filter((c) => !isLoops(c))
    if (blocks.some((b) => b.type === CUE_SHEET)) dropped.push('CUESHEET')
    blocks = blocks.filter((b) => b.type !== CUE_SHEET)
    // the time of day and beats say other things too, so they are carried, and named
    const placed = chunks.map((c) => ascii(c, 0)).filter((id) => /bext|acid/.test(id))
    if (placed.length) dropped.push(`new places for its ${placed.join(', ')} chunks`)
  }
  // a new encode given no Info holds none (its encoder writes no tags); a FLAC still gets its
  // comment block and PADDING here (withTags), never in the encoder, so it is copied once
  const bare = !blocks.length && !items.length && !chunks.length
  if (!Object.keys(kept).length && bare && kind !== 'flac') return { bytes, dropped, held: {} }
  // authors nobody edited keep every role the source's tags give a name (Lennon in both the
  // artist and the composer tag), which the Info cannot say
  const asRead =
    read?.meta && groupValue(kept, ['authors']) === groupValue(read.meta, ['authors'])
      ? { ...kept, authors: read.credits }
      : kept
  return { bytes: withTags(bytes, asRead, { blocks, items, chunks }), dropped, held: kept }
}

/**
 * Why `meta` cannot be saved into this opened file, or undefined: the editor's check of an
 * Info edit, so the edit is refused at once rather than at Save. The Info goes in with the
 * whole file encoded again in its own encoding, so that encoding needs a writer here, and
 * every field must fit.
 */
export function infoFault(bytes: Uint8Array, meta: ProjectMeta): string | undefined {
  const encoding = soundEncoding(bytes)
  if (!inPlaceWriterOf(encoding))
    return `${encoding ? ENCODINGS[encoding].name : 'this file'} is not written here, so its Info cannot be saved in it`
  const loss = tagLoss(bytes)
  if (loss) return `${loss}, so its Info cannot be saved in it`
  const dropped = unfit(meta, soundKind(bytes))
  return dropped.length ? cannotHold(dropped) : undefined
}

/** a writer of an encoding: encodeAudio's format and options, or the editor's WebCodecs one */
export interface EncodingWriter {
  format: 'wav' | 'flac' | 'mp3' | 'opus' | 'm4a'
  bits?: 16 | 24
  float?: 32
}

/**
 * The closed table of sound encodings told apart by their bytes (`soundEncoding`; docs/
 * format/gladaudio.md, One save rule): each with the exact extensions a file of it takes and
 * its writer, only where the writer writes that encoding exactly (no other depth, no other
 * codec). An encoding without a writer is never encoded again: a save after a sound edit
 * must go to another format. Opus and M4A are written by the editors (WebCodecs), not the
 * CLI.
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
  'wav-float64': { name: '64-bit float WAV', extensions: ['wav'] },
  'wav-other': { name: 'WAV in another coding', extensions: ['wav'] },
  flac16: { name: '16-bit FLAC', extensions: ['flac'], writer: { format: 'flac', bits: 16 } },
  flac24: { name: '24-bit FLAC', extensions: ['flac'], writer: { format: 'flac', bits: 24 } },
  'flac-other': { name: 'FLAC of another bit depth', extensions: ['flac'] },
  mp3: { name: 'MP3', extensions: ['mp3'], writer: { format: 'mp3' } },
  mp2: { name: 'MPEG audio Layer I or II', extensions: ['mp2', 'mpa'] },
  aac: { name: 'AAC (ADTS)', extensions: ['aac'] },
  m4a: { name: 'AAC in M4A', extensions: ['m4a'], writer: { format: 'm4a' } },
  'mp4-other': { name: 'M4A of another codec', extensions: ['m4a', 'mp4'] },
  opus: { name: 'Ogg Opus', extensions: ['opus', 'ogg'], writer: { format: 'opus' } },
  // the writer's Opus is stereo
  'opus-multi': { name: 'Ogg Opus of more than two channels', extensions: ['opus', 'ogg'] },
  vorbis: { name: 'Ogg Vorbis', extensions: ['ogg', 'oga'] },
} as const satisfies Record<
  string,
  { name: string; extensions: readonly string[]; writer?: EncodingWriter }
>

export type EncodingId = keyof typeof ENCODINGS

/** an encoding's writer, or undefined: it is never encoded again */
export const writerOf = (id: EncodingId | undefined): EncodingWriter | undefined =>
  id && 'writer' in ENCODINGS[id] ? (ENCODINGS[id] as { writer: EncodingWriter }).writer : undefined

/**
 * the writer a file of this encoding is saved again in place with, or undefined: none for an
 * MP4, whose codec its bytes cannot establish for certain (an inactive descriptor, an
 * AudioSpecificConfig of Layer III or ALS), so after a sound edit it is Save As (review r13)
 */
export const inPlaceWriterOf = (id: EncodingId | undefined): EncodingWriter | undefined =>
  id === 'm4a' || id === 'mp4-other' ? undefined : writerOf(id)

/** whether a file of this encoding may be named with this extension (an exact match) */
export const takesExtension = (id: EncodingId, ext: string): boolean =>
  (ENCODINGS[id].extensions as readonly string[]).includes(ext.toLowerCase())

/**
 * A sound file's encoding by its bytes, from the closed table (`ENCODINGS`), or undefined
 * for a file that is none of them (an Ogg of another codec, a FLAC behind an ID3 tag): such
 * a file is never encoded again. A WAV of any coding and a FLAC of any depth have one; an
 * MP4 is AAC only by the codec its sample entry names (sniffCodec), MPEG audio MP3 only by
 * its exact layer bits.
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
        return id in ENCODINGS ? (id as EncodingId) : 'wav-other'
      }
      at += 8 + size + (size & 1)
    }
    return 'wav-other'
  }
  if (head === 'fLaC') {
    if (b.length < 42) return 'flac-other'
    // STREAMINFO: bits per sample - 1 in 5 bits at byte 20 (low bit) and 21 (high 4)
    const id = `flac${(((b[20]! & 1) << 4) | (b[21]! >> 4)) + 1}`
    return id === 'flac16' || id === 'flac24' ? id : 'flac-other'
  }
  if (head === 'OggS')
    return ascii(b, 28, 8) === 'OpusHead'
      ? b[37]! > 2
        ? 'opus-multi'
        : 'opus'
      : ascii(b, 29, 6) === 'vorbis' && b[28] === 1
        ? 'vorbis'
        : undefined
  if (ascii(b, 4) === 'ftyp') return sniffCodec(b) === 'AAC' ? 'm4a' : 'mp4-other'
  // MPEG audio by its layer bits: 00 is AAC in ADTS, 01 Layer III (MP3), 10 and 11 Layers
  // II and I; an ID3 tag says nothing of what follows it
  let at = 0
  if (ascii(b, 0, 3) === 'ID3' && b.length >= 10)
    at =
      10 +
      (((b[6]! & 0x7f) << 21) | ((b[7]! & 0x7f) << 14) | ((b[8]! & 0x7f) << 7) | (b[9]! & 0x7f)) +
      (b[5]! & 0x10 ? 10 : 0)
  if (!isMpegFrame(b, at)) return undefined
  const layer = (b[at + 1]! >> 1) & 3
  return layer === 0 ? 'aac' : layer === 1 ? 'mp3' : 'mp2'
}

/** the kinds whose Info change is saved by encoding the sound again: lossless ones */
const LOSSLESS: readonly (SoundKind | undefined)[] = ['wav', 'flac']

/** how a save writes the sound file (`planSave`) */
export type SavePlan =
  | { route: 'keep' }
  | { route: 'encode'; encoding: EncodingId; writer: EncodingWriter }
  | { route: 'refuse'; why: string }

/**
 * The one save rule (docs/format/gladaudio.md, One save rule), for the editor and the CLI.
 * With no sound edit and no Info change since the file was opened or saved, no encoding
 * option and the destination in the source's own encoding (in place always), the save is the
 * source's own bytes (`keep`). An Info change alone encodes a WAV or a FLAC again (tags are
 * never rewritten in place); any other file's is refused, never encoded. Everything else encodes
 * in the destination's encoding (in place: the source's own) with that encoding's exact
 * writer, refused when it has none (an 8-bit or 64-bit float WAV, ALAC, MP2): never another
 * encoding under the file's name. In place only the source's own encoding is written, never
 * one asked for, and never an MP4's (`inPlaceWriterOf`; review r13).
 */
export function planSave(o: {
  /** the opened sound file's bytes; undefined for a new recording or a project */
  source: Uint8Array | undefined
  soundEdited: boolean
  infoChanged: boolean
  /** the destination is the opened file itself (a plain Save, an apply without --out) */
  inPlace: boolean
  /** an encoding option was given (a bit depth, a bitrate): `destination` is that encoding */
  explicit: boolean
  /** the encoding a file at the destination is written in, when it is not the source's */
  destination: EncodingId | undefined
}): SavePlan {
  const source = o.source ? soundEncoding(o.source) : undefined
  if (o.inPlace && o.explicit)
    return {
      route: 'refuse',
      why: 'a write into the file itself keeps its own encoding; another one is written to another file',
    }
  const encoding = o.inPlace ? source : o.destination
  if (o.source && !o.soundEdited && !o.explicit && source && encoding === source) {
    if (!o.infoChanged) return { route: 'keep' }
    if (!LOSSLESS.includes(soundKind(o.source)))
      return {
        route: 'refuse',
        why: `the Info of ${ENCODINGS[source].name} is not written without encoding its sound again`,
      }
  }
  const writer = o.inPlace ? inPlaceWriterOf(encoding) : writerOf(encoding)
  if (!encoding || !writer)
    return {
      route: 'refuse',
      why: `${encoding ? ENCODINGS[encoding].name : 'this file'} is not written here, so its sound cannot be saved in it`,
    }
  // tags this version cannot read or write again would be lost by an encode over the file
  // (review r16; area review, 2026-12-17)
  const loss = o.inPlace && o.source ? tagLoss(o.source) : undefined
  if (loss)
    return { route: 'refuse', why: `${loss}, so encoding its sound again in place would lose them` }
  return { route: 'encode', encoding, writer }
}
