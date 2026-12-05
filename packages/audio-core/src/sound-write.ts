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
function soundKind(b: Uint8Array): SoundKind | undefined {
  const head = ascii(b, 0)
  if (head === 'RIFF' || head === 'RF64' || head === 'BW64') return 'wav'
  if (head === 'fLaC') return 'flac'
  if (head === 'OggS') return 'ogg'
  if (ascii(b, 0, 3) === 'ID3' || isMpegFrame(b)) return 'mp3'
  if (ascii(b, 4) === 'ftyp') return 'm4a'
  return undefined
}

/** the tag each role is written to in a format with artist, composer and lyricist tags */
const ROLE_TAGS = ['artist', 'composer', 'lyricist'] as const
type HeldRole = (typeof ROLE_TAGS)[number]

/**
 * The one mapping of authors into a format (the writer writes these, the read-back expects
 * them): structured, in the order the file reads them back, each with the role it reads
 * back with. A WAV has one name tag: the artists (an author without a role is one), else
 * every author, all read back as artists. MP3, FLAC and Ogg have an artist, a composer and a
 * lyricist tag; with any artist they read back artists first, then composers, then
 * lyricists; a name once, with its first tag's role. Every author it cannot hold (another
 * role, a second entry of a name, a WAV's non-artists beside artists) is `dropped`, named.
 */
export function heldAuthors(
  authors: readonly Author[],
  kind: SoundKind | undefined,
): { held: Author[]; dropped: string[] } {
  const dropped: string[] = []
  const roleOf = (a: Author): string => (!a.role || a.role === 'author' ? 'artist' : a.role)
  const fields = kind ? SOUND_INFO_FIELDS[kind] : []
  if (!fields.includes('authors'))
    return { held: [], dropped: authors.map((a) => `${a.name} (${roleOf(a)})`) }
  const seen = new Set<string>()
  const once = (list: Author[]) =>
    list.filter((a) => {
      if (!seen.has(a.name)) {
        seen.add(a.name)
        return true
      }
      dropped.push(`${a.name} (${roleOf(a)})`)
      return false
    })
  if (kind === 'wav') {
    const artists = authors.filter((a) => roleOf(a) === 'artist')
    const named = artists.length ? artists : authors
    // the others are left out; without artists every author is named, each role but the
    // artist's lost
    for (const a of authors)
      if (!named.includes(a)) dropped.push(`${a.name} (${roleOf(a)})`)
      else if (roleOf(a) !== 'artist') dropped.push(`the ${roleOf(a)} role of ${a.name}`)
    return { held: once([...named]).map((a) => ({ name: a.name, role: 'artist' })), dropped }
  }
  const tagged = authors.filter((a) => {
    if ((ROLE_TAGS as readonly string[]).includes(roleOf(a))) return true
    dropped.push(`${a.name} (${roleOf(a)})`)
    return false
  })
  const hasArtist = tagged.some((a) => roleOf(a) === 'artist')
  // without an artist the artist tag names every author in order, so the order stays
  const ordered = hasArtist
    ? ROLE_TAGS.flatMap((role) => tagged.filter((a) => roleOf(a) === role))
    : tagged
  // a name in two tags reads back once, in its first place, with the composer's or the
  // lyricist's role before the artist's: only names that read back as written are held
  const held = once(ordered).map((a) => ({ name: a.name, role: roleOf(a) as HeldRole }))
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

/**
 * The one write of Info into a sound file: into another file the fields its format cannot
 * hold are left out and named in `dropped` (the editor's note, the CLI's and MCP's
 * `info_dropped` warning, a live export's `infoDropped`), never a refusal; into the source
 * itself any such field refuses. The result is read back and every non-empty field it was
 * given to hold must be in it as asked, in order; else InfoNotWritten names them (real
 * loss), and nothing may be written.
 */
export function writeSoundInfo(
  bytes: Uint8Array,
  meta: ProjectMeta,
  { keep, toSource }: InfoWrite,
): { bytes: Uint8Array; dropped: string[] } {
  const { kept, dropped } = holdable(meta, soundKind(bytes))
  if (toSource && dropped.length)
    throw new InfoNotWritten(
      `its tags cannot hold ${dropped.join('; ')} as asked, so nothing was written`,
    )
  let out: Uint8Array
  if (keep) {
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

/**
 * A sound file's encoding by its bytes, as a save compares it with its destination: the
 * container and, for WAV and FLAC, the sample format (`wav16`, `wav24`, `wavfloat`, `flac16`,
 * `flac24`; `wav8`, `wav32` and a float of 64 bits are never a destination, so they always
 * encode). Undefined for bytes it does not know.
 */
export function soundEncoding(b: Uint8Array): string | undefined {
  const kind = soundKind(b)
  if (kind === 'flac' && b.length >= 42) {
    // STREAMINFO: bits per sample - 1 in 5 bits at byte 20 (low bit) and 21 (high 4)
    const bits = (((b[20]! & 1) << 4) | (b[21]! >> 4)) + 1
    return `flac${bits}`
  }
  if (kind !== 'wav') return kind
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  for (let at = 12; at + 8 <= b.length;) {
    const size = view.getUint32(at + 4, true)
    if (ascii(b, at) === 'fmt ' && at + 24 <= b.length) {
      let format = view.getUint16(at + 8, true)
      if (format === 0xfffe && size >= 40 && at + 34 <= b.length)
        format = view.getUint16(at + 32, true)
      const bits = view.getUint16(at + 22, true)
      return format === 3 ? (bits === 32 ? 'wavfloat' : `wavfloat${bits}`) : `wav${bits}`
    }
    at += 8 + size + (size & 1)
  }
  return undefined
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
  source: string | undefined
  destination: string
}): 'keep' | 'encode' {
  return !o.soundEdited && !o.explicit && o.source !== undefined && o.source === o.destination
    ? 'keep'
    : 'encode'
}
