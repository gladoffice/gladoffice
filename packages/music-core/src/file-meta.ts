// SPDX-License-Identifier: Apache-2.0
/**
 * A song's `meta` (docs/format/gladmusic.md, The song's metadata; format-ops.md, Song
 * metadata): the common metadata of every format (`@gladoffice/gladformat/metadata`) with
 * `title` required, and music's own `transcription`. No imports of the file modules, so the
 * reader, the writer and `setMeta` share it without a cycle.
 */
import { z } from 'zod'
import {
  METADATA_FIELDS,
  METADATA_LIMITS,
  artistNames,
  authorNames,
  cleanMetadata,
  cut,
  writableText,
  joinList,
  readMetadata,
  roleOf,
  splitNames,
  type Author,
  type Metadata,
} from '@gladoffice/gladformat/metadata'
import type { FreeLicense, MusicMeta, Transcription } from './model'

/** `title`'s longest value */
export const TITLE_MAX = 200

/** Whether `title` is a song's title: at most TITLE_MAX characters, all of them ones XML can hold. */
export function isMusicTitle(title: unknown): title is string {
  if (typeof title !== 'string' || title.length > TITLE_MAX) return false
  // the common fields' character check (MusicXML and the score PDF write the title)
  let ok = true
  readMetadata({ title }, () => (ok = false))
  return ok
}
/**
 * A title an import takes from another format (an ABC `T:`, a MIDI track name, MusicXML's
 * work title): without the characters XML cannot hold, cut to TITLE_MAX at a whole character,
 * `fallback` when nothing is left, so the saved song reopens.
 */
export function importedTitle(raw: string | undefined, fallback = 'Untitled'): string {
  return cut(writableText(raw ?? '').trim(), TITLE_MAX) || fallback
}

/** An author's name an import takes from another format, cleaned the same way; '' for none. */
export const importedName = (raw: string): string =>
  cut(writableText(raw).trim(), METADATA_LIMITS.text)

/** the licence a free source takes in the common fields */
const LICENSE_OF: Record<FreeLicense, Metadata> = {
  CC0: { license: 'CC0-1.0' },
  'public-domain': { licenseText: 'Public domain' },
}

const freeLicense = z.enum(['CC0', 'public-domain'])
const object = <T extends z.ZodRawShape>(shape: T, strict: boolean) =>
  strict ? z.strictObject(shape) : z.object(shape)
/** `transcription`; a newer minor's unknown keys are dropped (`strict` false) */
function transcriptionSchema(strict: boolean) {
  const deviation = object(
    {
      kind: z.enum(['dropped', 'approximated', 'repaired', 'differs', 'corrected']),
      part: z.string().max(200).optional(),
      measure: z.number().int().min(0).optional(),
      what: z.string().max(400),
      explained: z.string().max(1000).optional(),
    },
    strict,
  )
  return object(
    {
      edition: z.string().max(400).optional(),
      deviations: z.array(deviation).max(100_000),
      others: z
        .array(
          object(
            {
              url: z.string().min(1).max(2000),
              edition: z.string().max(400).optional(),
              license: freeLicense,
            },
            strict,
          ),
        )
        .max(16)
        .optional(),
      record: z.string().min(1).max(2000).optional(),
    },
    strict,
  )
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const pathText = (path: readonly PropertyKey[]) =>
  path.map((key) => (typeof key === 'number' ? `[${key}]` : `.${String(key)}`)).join('')

type Problem = { message: string; at: string }

/** A source as a sources manifest gives it (`import-musicxml --manifest`, the classical lists) */
export type SourceRecord = Transcription & { url: string; license: FreeLicense }

/** A manifest's source record as `meta`'s `source`, licence and `transcription`. */
export function fromSourceRecord({
  url,
  license,
  ...transcription
}: SourceRecord): Pick<MusicMeta, 'source' | 'license' | 'licenseText' | 'transcription'> {
  return { ...LICENSE_OF[license], source: url, transcription }
}

/**
 * The song's `meta`, or what is wrong with it and where (`meta.authors[0].name`). A file of a
 * newer minor version (`newer`) has its unknown keys ignored.
 */
export function readMusicMeta(raw: unknown, newer: boolean): { meta: MusicMeta } | Problem {
  if (!isRecord(raw)) return { message: 'expected an object', at: 'meta' }
  const { title, transcription, ...rest } = raw
  if (!isMusicTitle(title))
    return {
      message: `expected a string of at most ${TITLE_MAX} characters XML can hold`,
      at: 'meta.title',
    }
  for (const key of Object.keys(rest))
    if (!(METADATA_FIELDS as readonly string[]).includes(key)) {
      if (!newer) return { message: 'unknown field', at: `meta.${key}` }
      delete rest[key]
    }
  let bad: string | undefined
  // a newer minor may add keys inside an author: ignored like its other unknown keys
  const meta = readMetadata(rest, (path, unknown) => {
    if (!(newer && unknown)) bad ??= path
  })
  if (bad !== undefined)
    return { message: 'not valid (docs/format/README.md, Common metadata)', at: `meta.${bad}` }
  let record: Transcription | undefined
  if (transcription !== undefined) {
    const parsed = transcriptionSchema(!newer).safeParse(transcription)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]!
      const at = `meta.transcription${pathText(issue.path)}`
      return issue.code === 'unrecognized_keys'
        ? { message: 'unknown field', at: `${at}.${issue.keys[0]}` }
        : { message: issue.message, at }
    }
    record = parsed.data as Transcription
  }
  return { meta: { title, ...cleanMetadata(meta), ...(record ? { transcription: record } : {}) } }
}

/** `meta` as the file writes it: title, the common fields in field order, transcription. */
export function writeMusicMeta(meta: MusicMeta): Record<string, unknown> {
  const { title: _title, ...common } = cleanMetadata(meta)
  const t = meta.transcription
  return {
    title: meta.title,
    ...common,
    ...(t
      ? {
          transcription: {
            ...(t.edition !== undefined ? { edition: t.edition } : {}),
            deviations: t.deviations.map((d) => ({
              kind: d.kind,
              ...(d.part !== undefined ? { part: d.part } : {}),
              ...(d.measure !== undefined ? { measure: d.measure } : {}),
              what: d.what,
              ...(d.explained !== undefined ? { explained: d.explained } : {}),
            })),
            ...(t.others
              ? {
                  others: t.others.map((o) => ({
                    url: o.url,
                    ...(o.edition !== undefined ? { edition: o.edition } : {}),
                    license: o.license,
                  })),
                }
              : {}),
            ...(t.record !== undefined ? { record: t.record } : {}),
          },
        }
      : {}),
  }
}

/** The score's byline: the composers' names, else every author's, joined with `"; "`. */
export function byline(meta: MusicMeta): string {
  const composers = authorNames(meta, 'composer')
  return joinList(composers.length ? composers : authorNames(meta))
}

/**
 * The tags of a rendered sound (`withTags`, `@gladoffice/audio-core/tags`): the title, the
 * artist tag's names (the artists, else every author) and the description, the fields its
 * writer takes today.
 */
export function soundTags(meta: MusicMeta): { title: string; artist?: string; comment?: string } {
  const artist = joinList(artistNames(meta))
  return {
    title: meta.title,
    ...(artist ? { artist } : {}),
    ...(meta.description ? { comment: meta.description } : {}),
  }
}

/** The composers' names joined with `"; "` (the Song tab's Composer field). */
export const composersText = (meta: MusicMeta): string => joinList(authorNames(meta, 'composer'))

/** The authors with the composers replaced by the names in `text` (split at `;`), the others kept. */
export function withComposers(meta: MusicMeta, text: string): Author[] {
  const others = (meta.authors ?? []).filter((a) => roleOf(a) !== 'composer')
  return [...splitNames(text).map((name) => ({ name, role: 'composer' })), ...others]
}

/** The free licence `meta` gives a transcribed source: CC0, public domain, or none. */
export function freeLicenseOf(meta: MusicMeta): FreeLicense | undefined {
  if (meta.license === 'CC0-1.0') return 'CC0'
  if (!meta.license && meta.licenseText === 'Public domain') return 'public-domain'
  return undefined
}
