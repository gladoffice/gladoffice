// SPDX-License-Identifier: Apache-2.0
/**
 * The song's lyric lines (verses 1 to 8): each line's language and the line it translates
 * (owner decision, 2026-12-01; docs/format/gladmusic.md, Lyric lines). Absent, the lines
 * carry no language, as before. Shared by the reader and `setMeta`.
 */

export interface LyricLine {
  /** a short BCP-47 tag: `zh`, `en`, `pt-BR`, `zh-Hant` */
  lang?: string
  /** the line this one translates */
  translationOf?: number
}
/** Line number ("1" to "8") → its description. */
export type LyricLines = Record<string, LyricLine>

/** A language, an optional script and an optional region: no variants or extensions. */
export const LYRIC_LANG = /^[A-Za-z]{2,3}(?:-[A-Za-z]{4})?(?:-(?:[A-Za-z]{2}|\d{3}))?$/
const LINE = /^[1-8]$/

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)

/**
 * What is wrong with `lines`, with its path under `lyricLines` (`.2.translationOf`), or
 * nothing: lines 1 to 8, known fields, a short BCP-47 `lang`, a `translationOf` naming
 * another listed line, and no circle of translations.
 */
export function lyricLinesProblem(lines: unknown): { message: string; at: string } | undefined {
  if (!isRecord(lines)) return { message: 'expected an object of lyric lines', at: '' }
  for (const [key, line] of Object.entries(lines)) {
    const at = `.${key}`
    if (!LINE.test(key)) return { message: 'a lyric line is 1 to 8', at }
    if (!isRecord(line)) return { message: 'expected {lang?, translationOf?}', at }
    for (const field of Object.keys(line))
      if (field !== 'lang' && field !== 'translationOf')
        return { message: 'unknown field', at: `${at}.${field}` }
    if (line.lang !== undefined && !(typeof line.lang === 'string' && LYRIC_LANG.test(line.lang)))
      return { message: 'expected a short BCP-47 language tag', at: `${at}.lang` }
    const of = line.translationOf
    if (of === undefined) continue
    if (!Number.isInteger(of) || (of as number) < 1 || (of as number) > 8)
      return { message: 'expected a lyric line, 1 to 8', at: `${at}.translationOf` }
    if (String(of) === key)
      return { message: 'a line is no translation of itself', at: `${at}.translationOf` }
    if (!Object.hasOwn(lines, String(of)))
      return { message: `line ${String(of)} is not in lyricLines`, at: `${at}.translationOf` }
  }
  for (const key of Object.keys(lines)) {
    const seen = new Set([key])
    let next = (lines[key] as LyricLine).translationOf
    while (next !== undefined) {
      if (seen.has(String(next)))
        return { message: 'translations go round in a circle', at: `.${key}.translationOf` }
      seen.add(String(next))
      next = (lines[String(next)] as LyricLine).translationOf
    }
  }
  return undefined
}
