// SPDX-License-Identifier: Apache-2.0
/**
 * A song's lyric versions (owner decision, 2026-12-03; docs/format/gladmusic.md, Lyric
 * versions): the same song's words in several languages, or several sets of words, each
 * with its own verses, and the default one the score shows and exports write. Shared by the
 * reader, the version ops, the importers and the library.
 */
import type { Lyric, MusicDoc, NoteEvent } from './model'

export interface LyricVersion {
  /** a short BCP-47 tag: `zh`, `en`, `pt-BR`, `zh-Hant`; `und` when not known */
  lang: string
  /** a label for a version its language alone does not tell apart */
  name?: string
}
export interface LyricVersions {
  /** the version the score shows and exports write */
  default: string
  /** id → version, in the order the editor lists them */
  versions: Record<string, LyricVersion>
}

/** A language, an optional script and an optional region: no variants or extensions. */
export const LYRIC_LANG = /^[A-Za-z]{2,3}(?:-[A-Za-z]{4})?(?:-(?:[A-Za-z]{2}|\d{3}))?$/
/** A version id: short and stable, safe inside a mark name (`lyric[de-2]=`). */
export const LYRIC_VERSION_ID = /^[A-Za-z0-9][A-Za-z0-9-]{0,23}$/
export const MAX_LYRIC_VERSIONS = 32
export const MAX_LYRIC_VERSION_NAME = 64
/** The language of words whose language is not known (ABC, MIDI, MusicXML without xml:lang). */
export const UNKNOWN_LYRIC_LANG = 'und'

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)

/** What is wrong with one version, with its path under the version (`.lang`), or nothing. */
export function lyricVersionProblem(version: unknown): { message: string; at: string } | undefined {
  if (!isRecord(version)) return { message: 'expected {lang, name?}', at: '' }
  for (const field of Object.keys(version))
    if (field !== 'lang' && field !== 'name') return { message: 'unknown field', at: `.${field}` }
  if (!(typeof version.lang === 'string' && LYRIC_LANG.test(version.lang)))
    return { message: 'expected a short BCP-47 language tag', at: '.lang' }
  if (
    version.name !== undefined &&
    !(
      typeof version.name === 'string' &&
      version.name.trim() !== '' &&
      [...version.name].length <= MAX_LYRIC_VERSION_NAME
    )
  )
    return { message: `expected a name of 1 to ${MAX_LYRIC_VERSION_NAME} characters`, at: '.name' }
  return undefined
}

/**
 * What is wrong with `lyrics`, with its path under `lyrics` (`.versions.de.lang`), or
 * nothing: known fields, 1 to 32 versions with good ids, each version good, and a default
 * that is one of them.
 */
export function lyricVersionsProblem(lyrics: unknown): { message: string; at: string } | undefined {
  if (!isRecord(lyrics)) return { message: 'expected {default, versions}', at: '' }
  for (const field of Object.keys(lyrics))
    if (field !== 'default' && field !== 'versions')
      return { message: 'unknown field', at: `.${field}` }
  const { versions } = lyrics
  if (!isRecord(versions)) return { message: 'expected an object of versions', at: '.versions' }
  const ids = Object.keys(versions)
  if (ids.length < 1 || ids.length > MAX_LYRIC_VERSIONS)
    return { message: `1 to ${MAX_LYRIC_VERSIONS} versions`, at: '.versions' }
  for (const id of ids) {
    if (!LYRIC_VERSION_ID.test(id))
      return {
        message: 'a version id is 1 to 24 letters, digits and hyphens',
        at: `.versions.${id}`,
      }
    const problem = lyricVersionProblem(versions[id])
    if (problem) return { message: problem.message, at: `.versions.${id}${problem.at}` }
  }
  if (typeof lyrics.default !== 'string' || !Object.hasOwn(versions, lyrics.default))
    return {
      message: `${JSON.stringify(lyrics.default)} is not one of the versions`,
      at: '.default',
    }
  return undefined
}

/**
 * `lyrics` with only the fields this version knows (`default`, `versions`, a version's `lang`
 * and `name`): a newer minor version's are ignored when it opens read-only (docs/format/README.md).
 */
export function knownLyricFields(lyrics: unknown): LyricVersions {
  if (!isRecord(lyrics)) return lyrics as LyricVersions
  const versions = isRecord(lyrics.versions)
    ? Object.fromEntries(
        Object.entries(lyrics.versions).map(([id, v]) => [
          id,
          isRecord(v) ? { lang: v.lang, ...(v.name !== undefined ? { name: v.name } : {}) } : v,
        ]),
      )
    : lyrics.versions
  return { default: lyrics.default, versions } as LyricVersions
}

/** A new version's id: its language in lower case, then `-2`, `-3` … when taken. */
export function lyricVersionId(lang: string, taken: Iterable<string>): string {
  const used = new Set(taken)
  const base = lang.toLowerCase().slice(0, 20)
  let id = base
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`
  return id
}

/** Every note event of the score, in section, bar and track order. */
export function* scoreEvents(doc: Pick<MusicDoc, 'sections'>): Generator<NoteEvent> {
  for (const section of doc.sections)
    for (const bar of section.bars) for (const events of Object.values(bar.notes)) yield* events
}

/** The lyrics of a note in the file's order: versions as `order` lists them, then verses. */
export function sortedLyrics(lyric: Lyric[], order: readonly string[]): Lyric[] {
  const rank = new Map(order.map((id, i) => [id, i]))
  return [...lyric].sort(
    (a, b) =>
      (rank.get(a.version) ?? order.length) - (rank.get(b.version) ?? order.length) ||
      (a.verse ?? 1) - (b.verse ?? 1),
  )
}

/** Puts every note's lyrics in the file's order (`sortedLyrics`). */
export function sortScoreLyrics(doc: MusicDoc): void {
  const order = Object.keys(doc.lyrics?.versions ?? {})
  for (const event of scoreEvents(doc))
    if (event.lyric) event.lyric = sortedLyrics(event.lyric, order)
}

/**
 * Pasted events' syllables as the score keeps them, in its order: a syllable of a version the
 * score does not have (a paste from another song or application) goes to the score's default
 * version when the note has none of that verse there, and is dropped otherwise or when the
 * score has no versions.
 */
export function fitPastedLyrics(events: NoteEvent[], doc: Pick<MusicDoc, 'lyrics'>): void {
  const known = doc.lyrics?.versions ?? {}
  const order = Object.keys(known)
  for (const event of events) {
    if (!event.lyric) continue
    const kept = event.lyric.filter((l) => Object.hasOwn(known, l.version))
    if (doc.lyrics)
      for (const l of event.lyric)
        if (
          !Object.hasOwn(known, l.version) &&
          !kept.some((k) => k.version === doc.lyrics!.default && (k.verse ?? 1) === (l.verse ?? 1))
        )
          kept.push({ ...l, version: doc.lyrics.default })
    if (kept.length) event.lyric = sortedLyrics(kept, order)
    else delete event.lyric
  }
}

/** The syllables of a note in the default version, verses in order (what the score shows). */
export const shownLyrics = (
  event: Pick<NoteEvent, 'lyric'>,
  doc: Pick<MusicDoc, 'lyrics'>,
): Lyric[] => (event.lyric ?? []).filter((l) => l.version === doc.lyrics?.default)

/**
 * A copy of the score whose notes keep the default version's syllables alone: what an export
 * that writes one set of words (ABC) writes.
 */
export function defaultLyricsOnly(doc: MusicDoc): MusicDoc {
  if (!doc.lyrics) return doc
  const copy = structuredClone(doc)
  for (const event of scoreEvents(copy)) {
    if (!event.lyric) continue
    const shown = shownLyrics(event, copy)
    if (shown.length) event.lyric = shown
    else delete event.lyric
  }
  copy.lyrics = {
    default: doc.lyrics.default,
    versions: { [doc.lyrics.default]: doc.lyrics.versions[doc.lyrics.default]! },
  }
  return copy
}

/**
 * Gives a score made from loose events (a clipboard's) the versions its syllables name: those
 * of `from` (the song the events were copied from) as that song has them, its default the
 * default; any other of an unknown language; else the first one the default.
 */
export function declareLyricVersions(doc: MusicDoc, from?: LyricVersions): void {
  const versions: Record<string, LyricVersion> = structuredClone(from?.versions ?? {})
  for (const event of scoreEvents(doc))
    for (const l of event.lyric ?? []) versions[l.version] ??= { lang: UNKNOWN_LYRIC_LANG }
  const ids = Object.keys(versions)
  if (ids.length) doc.lyrics = { default: from?.default ?? ids[0]!, versions }
  sortScoreLyrics(doc)
}

/**
 * After an import that wrote each syllable's language tag as its `version` (`und` without
 * one) and its line number as its `verse`: one version per tag, case-insensitively (`DE` is
 * `de`), in the order they first appear; a tag this format does not take (`de-1901`) is a
 * version of its own in `und`, so its lines stay apart. With `renumber` (MusicXML) a
 * version's lines are its verses 1, 2 … in the order of their numbers; without (ABC, whose
 * `w:` lines are the verses already) they keep their numbers. A note's second syllable of a
 * version and verse is dropped. The first version is the default; a score without syllables
 * gets no `lyrics`.
 */
export function finishImportedLyrics(doc: MusicDoc, renumber = true): void {
  const lines = new Map<string, { lang: string; numbers: Set<number> }>()
  for (const event of scoreEvents(doc))
    for (const l of event.lyric ?? []) {
      const key = l.version.toLowerCase()
      if (!lines.has(key))
        lines.set(key, {
          lang: LYRIC_LANG.test(l.version) ? l.version : UNKNOWN_LYRIC_LANG,
          numbers: new Set(),
        })
      lines.get(key)!.numbers.add(l.verse ?? 1)
    }
  if (!lines.size) {
    delete doc.lyrics
    return
  }
  const ids = new Map<string, string>()
  const versions: Record<string, LyricVersion> = {}
  for (const [key, { lang }] of lines) {
    const id = lyricVersionId(lang, Object.keys(versions))
    ids.set(key, id)
    versions[id] = { lang }
  }
  const verses = new Map(
    [...lines].map(([key, { numbers }]) => [
      key,
      new Map([...numbers].sort((a, b) => a - b).map((n, i) => [n, renumber ? i + 1 : n])),
    ]),
  )
  for (const event of scoreEvents(doc)) {
    if (!event.lyric) continue
    const seen = new Set<string>()
    event.lyric = event.lyric.flatMap((l) => {
      const key = l.version.toLowerCase()
      const verse = verses.get(key)!.get(l.verse ?? 1)!
      const version = ids.get(key)!
      if (seen.has(`${version} ${verse}`)) return []
      seen.add(`${version} ${verse}`)
      const { verse: _, ...rest } = l
      return [{ ...rest, version, ...(verse !== 1 ? { verse } : {}) }]
    })
  }
  doc.lyrics = { default: ids.values().next().value!, versions }
  sortScoreLyrics(doc)
}

/**
 * The version of `doc` in the interface language `lang`: one of exactly that language,
 * else of its language alone (`pt` for `pt-BR`); Traditional Chinese (`zh-TW`, `zh-Hant`)
 * takes `zh-Hant` or `zh-TW` and never Simplified Chinese. Undefined when it has none.
 */
export function lyricVersionFor(doc: Pick<MusicDoc, 'lyrics'>, lang: string): string | undefined {
  const versions = Object.entries(doc.lyrics?.versions ?? {})
  const lower = (s: string) => s.toLowerCase()
  const wanted = lower(lang)
  const hant = wanted === 'zh-tw' || wanted === 'zh-hant' || wanted === 'zh-hk'
  const exact = versions.find(([, v]) =>
    hant ? ['zh-hant', 'zh-tw', 'zh-hk'].includes(lower(v.lang)) : lower(v.lang) === wanted,
  )
  if (exact || hant) return exact?.[0]
  const primary = wanted.split('-')[0]!
  return versions.find(
    ([, v]) =>
      lower(v.lang).split('-')[0] === primary &&
      !['zh-hant', 'zh-tw', 'zh-hk'].includes(lower(v.lang)),
  )?.[0]
}
