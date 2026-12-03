// SPDX-License-Identifier: Apache-2.0
/**
 * The Lyrics menu of the Marks tab (docs/spec/music/editor.md, Lyrics entry › Lyric
 * versions): the versions' labels and the ops of its choices. The version the score shows is
 * the song's default, so choosing one is one `selectLyricVersion` op.
 */
import { LANGS } from '@gladoffice/i18n'
import { lyricVersionId, type LyricVersion, type MusicDoc } from '@gladoffice/music-core'

type Op = Record<string, unknown>

/** The lyric language of an interface language: Traditional Chinese is `zh-Hant`. */
export const lyricLangOf = (lang: string): string =>
  lang === 'zh-TW' || lang === 'zh-HK' ? 'zh-Hant' : lang

/** The languages a new version can take: the interface languages, as lyric languages. */
export const LYRIC_LANGS: readonly string[] = LANGS.map(lyricLangOf)

/** A language's name in the interface language (the tag itself when it has none). */
export function languageName(lang: string, uiLang: string): string {
  try {
    return new Intl.DisplayNames([uiLang], { type: 'language' }).of(lang) ?? lang
  } catch {
    return lang
  }
}

/** "German", or "German · Fest" for a version with a name. */
export const versionLabel = (version: LyricVersion, uiLang: string): string =>
  `${languageName(version.lang, uiLang)}${version.name ? ` · ${version.name}` : ''}`

/** A new version copying the shown one's words, shown at once. */
export function newVersionOps(doc: MusicDoc, lang: string, name: string): Op[] {
  const id = lyricVersionId(lang, Object.keys(doc.lyrics?.versions ?? {}))
  return [
    {
      op: 'addLyricVersion',
      lang,
      id,
      ...(name.trim() ? { name: name.trim() } : {}),
      ...(doc.lyrics ? { copyFrom: doc.lyrics.default } : {}),
    },
    { op: 'selectLyricVersion', version: id },
  ]
}

/** The shown version with another language or name (an empty name removes it). */
export function renameVersionOps(doc: MusicDoc, lang: string, name: string): Op[] {
  if (!doc.lyrics) return []
  return [
    {
      op: 'renameLyricVersion',
      version: doc.lyrics.default,
      lang,
      name: name.trim() ? name.trim() : null,
    },
  ]
}

/**
 * The ops the lyrics field runs, after a version in the interface language when the song
 * has none yet: the first syllable of a song makes its first version, in the same step.
 */
export const withFirstVersion = (doc: MusicDoc, ops: unknown[], uiLang: string): unknown[] =>
  doc.lyrics || !ops.length ? ops : [{ op: 'addLyricVersion', lang: lyricLangOf(uiLang) }, ...ops]
