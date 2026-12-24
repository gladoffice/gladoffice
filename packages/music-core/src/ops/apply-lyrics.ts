// SPDX-License-Identifier: Apache-2.0
// Applying the lyrics ops: syllables and lyric versions (../ops.ts; format-ops.md, Op catalog;
// docs/format/gladmusic.md, Lyric versions).
import type { MusicDoc, NoteEvent } from '../model'
import { splitLyrics, withLyric } from '../lyrics'
import { MAX_LYRIC_VERSIONS, lyricVersionId, scoreEvents, sortScoreLyrics } from '../lyric-versions'
import type { MusicOp } from './schemas'
import { rejected } from './catalog'
import { checkNote, findBar, findSection, findTrack, setLyric, voiceList } from './helpers'

type LyricsOp = Extract<
  MusicOp,
  {
    op:
      | 'setLyric'
      | 'setLyrics'
      | 'addLyricVersion'
      | 'renameLyricVersion'
      | 'deleteLyricVersion'
      | 'selectLyricVersion'
  }
>

/**
 * The version a syllable op writes into (format-ops.md, Op catalog › setLyric): with `lang`,
 * the named version or else the song's first in that language, added when the song has none
 * (named after the language; the default when it is the first); without, `versionOf`'s.
 */
function wordsVersion(
  doc: MusicDoc,
  version: string | undefined,
  lang: string | undefined,
  op: LyricsOp['op'],
): string {
  if (lang === undefined) return versionOf(doc, version, op)
  const versions = doc.lyrics?.versions ?? {}
  // a language tag is case-insensitive (BCP 47): EN is en
  const same = (other: string) => other.toLowerCase() === lang.toLowerCase()
  const id = version ?? Object.entries(versions).find(([, v]) => same(v.lang))?.[0] ?? undefined
  if (id !== undefined && Object.hasOwn(versions, id)) {
    if (!same(versions[id]!.lang))
      throw rejected(`the lyric version "${id}" is in ${versions[id]!.lang}, not ${lang}`, op)
    return id
  }
  if (Object.keys(versions).length >= MAX_LYRIC_VERSIONS)
    throw rejected(`a song keeps at most ${MAX_LYRIC_VERSIONS} lyric versions`, op)
  const added = id ?? lyricVersionId(lang, Object.keys(versions))
  doc.lyrics = {
    default: doc.lyrics?.default ?? added,
    versions: { ...versions, [added]: { lang } },
  }
  return added
}

/** The version an op names, or the song's default; refused when the song has no such version. */
function versionOf(doc: MusicDoc, version: string | undefined, op: LyricsOp['op']): string {
  if (!doc.lyrics)
    throw rejected(
      "the song has no lyric versions: give lang (the words' language), or add one with addLyricVersion first",
      op,
    )
  const id = version ?? doc.lyrics.default
  if (!Object.hasOwn(doc.lyrics.versions, id))
    throw rejected(
      `no lyric version "${id}" (the song has ${Object.keys(doc.lyrics.versions).join(', ')})`,
      op,
    )
  return id
}

const label = (doc: MusicDoc, id: string) => {
  const v = doc.lyrics!.versions[id]!
  return `"${id}" (${v.lang}${v.name ? `, ${v.name}` : ''})`
}

/** Syllables, and adding, renaming, deleting and choosing lyric versions. */
export function applyLyricsOp(doc: MusicDoc, op: LyricsOp): string {
  switch (op.op) {
    case 'setLyric': {
      const section = findSection(doc, op.section)
      const track = findTrack(doc, op.track, 'notes')
      const list = voiceList(doc, section, op.bar, track, op.voice)
      checkNote(list.events, op.note)
      const version = wordsVersion(doc, op.version, op.lang, op.op)
      const order = Object.keys(doc.lyrics!.versions)
      const event = list.events[op.note - 1]!
      const verse = op.verse ?? 1
      if (op.text === null)
        setLyric(event, withLyric(event.lyric, version, verse, undefined, order))
      else {
        if (event.pitch === null) throw rejected('a rest has no lyric', op.op)
        const syllabic = op.syllabic && op.syllabic !== 'single' ? op.syllabic : undefined
        setLyric(
          event,
          withLyric(
            event.lyric,
            version,
            verse,
            {
              text: op.text,
              version,
              ...(verse !== 1 ? { verse } : {}),
              ...(syllabic ? { syllabic } : {}),
              ...(op.extend ? { extend: true as const } : {}),
            },
            order,
          ),
        )
      }
      list.save()
      return `${section.name} bar ${op.bar} note ${op.note}: ${version} verse ${verse} ${op.text === null ? 'removed' : `"${op.text}"`}`
    }
    case 'setLyrics': {
      const section = findSection(doc, op.section)
      const track = findTrack(doc, op.track, 'notes')
      findBar(section, op.bar)
      const version = wordsVersion(doc, op.version, op.lang, op.op)
      const order = Object.keys(doc.lyrics!.versions)
      const most = splitLyrics(op.text).length
      if (!most) throw rejected('the text has no syllables', op.op)
      const verse = op.verse ?? 1
      const sung: { event: NoteEvent; save(): void }[] = []
      let tiedIn = false
      for (let b = op.bar; b <= section.bars.length && sung.length < most; b++) {
        const list = voiceList(doc, section, b, track, op.voice)
        if (b === op.bar && op.note) checkNote(list.events, op.note)
        const start = b === op.bar && op.note ? op.note - 1 : 0
        for (let k = start; k < list.events.length && sung.length < most; k++) {
          const event = list.events[k]!
          if (event.grace) continue
          if (event.pitch === null) {
            tiedIn = false
            continue
          }
          const continues = tiedIn
          tiedIn = !!event.tie
          if (!continues) sung.push({ event, save: () => list.save() })
        }
      }
      const steps = splitLyrics(op.text, sung.length)
      sung.slice(0, steps.length).forEach(({ event, save }, i) => {
        const step = steps[i]!
        const next =
          'hold' in step ? undefined : { ...step, version, ...(verse !== 1 ? { verse } : {}) }
        setLyric(event, withLyric(event.lyric, version, verse, next, order))
        save()
      })
      const left = steps.slice(sung.length).filter((s) => !('hold' in s)).length
      if (left)
        throw rejected(
          `${left} syllable${left === 1 ? ' has' : 's have'} no note left in the section`,
          op.op,
        )
      return `${section.name} bar ${op.bar}: ${version} verse ${verse}, ${steps.filter((s) => !('hold' in s)).length} syllables`
    }
    case 'addLyricVersion': {
      const versions = doc.lyrics?.versions ?? {}
      if (Object.keys(versions).length >= MAX_LYRIC_VERSIONS)
        throw rejected(`a song keeps at most ${MAX_LYRIC_VERSIONS} lyric versions`, op.op)
      if (op.id !== undefined && Object.hasOwn(versions, op.id))
        throw rejected(`the lyric version "${op.id}" is already there`, op.op)
      if (op.copyFrom !== undefined) versionOf(doc, op.copyFrom, op.op)
      const id = op.id ?? lyricVersionId(op.lang, Object.keys(versions))
      doc.lyrics = {
        default: doc.lyrics?.default ?? id,
        versions: { ...versions, [id]: { lang: op.lang, ...(op.name ? { name: op.name } : {}) } },
      }
      if (op.copyFrom !== undefined)
        for (const event of scoreEvents(doc))
          for (const l of event.lyric ?? [])
            if (l.version === op.copyFrom) event.lyric!.push({ ...l, version: id })
      sortScoreLyrics(doc)
      return `lyric version ${label(doc, id)} added${op.copyFrom ? ` from "${op.copyFrom}"` : ''}`
    }
    case 'renameLyricVersion': {
      const id = versionOf(doc, op.version, op.op)
      const version = doc.lyrics!.versions[id]!
      if (op.lang !== undefined) version.lang = op.lang
      if (op.name === null) delete version.name
      else if (op.name !== undefined) version.name = op.name
      return `lyric version ${label(doc, id)}`
    }
    case 'deleteLyricVersion': {
      const id = versionOf(doc, op.version, op.op)
      const { [id]: _, ...rest } = doc.lyrics!.versions
      for (const event of scoreEvents(doc)) {
        if (!event.lyric) continue
        const kept = event.lyric.filter((l) => l.version !== id)
        if (kept.length) event.lyric = kept
        else delete event.lyric
      }
      const left = Object.keys(rest)
      if (!left.length) {
        delete doc.lyrics
        return `lyric version "${id}" deleted; the song has no lyrics`
      }
      doc.lyrics = {
        default: doc.lyrics!.default === id ? left[0]! : doc.lyrics!.default,
        versions: rest,
      }
      return `lyric version "${id}" deleted; "${doc.lyrics.default}" is the default`
    }
    case 'selectLyricVersion': {
      const id = versionOf(doc, op.version, op.op)
      doc.lyrics!.default = id
      return `lyric version ${label(doc, id)} is the default`
    }
  }
}
