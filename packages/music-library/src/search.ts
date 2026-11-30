// SPDX-License-Identifier: Apache-2.0
/**
 * Search (docs/spec/music-library.md, Library view › Search): names, descriptions, style
 * names and ids, places, regions, moods, uses, tags, instruments, collection, mode, meter
 * and author (a composer by every name it has), in English and in the interface language,
 * with the search words of every value (`terms/<lang>.json`). Every word must match; a
 * Latin word matches the start of a word, a word in a script without spaces anywhere; a
 * run of such a script is split into the words the library knows. Filler words ("music",
 * "for") are dropped while another word is left. Ranked name first, then style and place,
 * then tags, then description, and a query of several words said together in a field first;
 * ties keep the catalogue order.
 */
import type { LibraryCatalog, LibraryTerms } from './catalog'
import { styleLabelKey } from './catalog'
import { composerSearchWords, type ComposerNames } from './composers'
import { modeOf } from './facets'
import { pieceTags } from './tags'

export interface SearchTexts {
  /** a dictionary key's labels: the English one and the interface language's */
  labels(key: string): readonly string[]
  /** English descriptions (`search.json`) */
  descriptions?: Readonly<Record<string, string>>
  /** names and descriptions in the interface language (`i18n/<lang>.json`) */
  names?: Readonly<Record<string, readonly [string, string]>>
  /** composers' names in the interface language (English and aliases included) */
  composers?: ComposerNames | null
  /** search words: English's and the interface language's `terms/<lang>.json` */
  terms?: readonly (LibraryTerms | null | undefined)[]
}

const WEIGHTS = [8, 4, 2, 1] as const

export interface SearchIndex {
  ids: string[]
  /** per piece: name, style and place, tags, description */
  fields: [string, string, string, string][]
  /** the words of the styles and tags in scripts without spaces, to split a query run */
  words: Set<string>
}

/** Lower case, Latin accents dropped, anything but letters and digits a single space. */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim()
}

const NO_SPACES =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u
const NO_SPACES_RUN = new RegExp(`${NO_SPACES.source}+`, 'gu')

/** Words a query may carry that name no piece ("sad piano music", or "wedding music" in Chinese). */
const FILLER = new Set([
  ...['music', 'musical', 'song', 'songs', 'track', 'tracks', 'tune', 'tunes', 'instrumental'],
  ...['a', 'an', 'the', 'for', 'with', 'and', 'of', 'in', 'to', 'some', 'my'],
  ...['musik', 'musique', 'musica', 'muziek', 'muzyka', 'hudba', 'musikk', 'muzik', 'nhac'],
  ...['для', 'музыка', 'музыку', 'pour', 'de', 'la', 'le', 'des', 'para', 'per', 'fur', 'voor'],
  ...['音乐', '音樂', '歌曲', '曲子', '的', '音楽', '曲', 'の', '음악', '노래', 'เพลง', 'ดนตรี'],
  ...['संगीत', 'موسيقى', 'מוזיקה'],
])

export function buildSearchIndex(catalog: LibraryCatalog, texts: SearchTexts): SearchIndex {
  const styles = new Map(catalog.styles.map((style) => [style.id, style]))
  const terms = (texts.terms ?? []).filter((file): file is LibraryTerms => !!file)
  // a value's labels and its search words
  const words = (...keys: string[]) =>
    keys.flatMap((key) => [...texts.labels(key), ...terms.flatMap((file) => file[key] ?? [])])
  const ids: string[] = []
  const fields: SearchIndex['fields'] = []
  const known = new Set<string>()
  for (const piece of catalog.pieces) {
    const style = styles.get(piece.style)
    const own = texts.names?.[piece.id]
    const name = [piece.name, own?.[0] ?? ''].join(' ')
    const styleText = [
      style?.name ?? '',
      piece.style,
      ...(style
        ? words(
            styleLabelKey(style),
            ...(style.labelId ? [`style_${style.id}`] : []),
            style.group === 'classical' ? 'collection_classical' : `group_${style.group}`,
          )
        : []),
      ...(style?.region ? words(`region_${style.region}`, `regionPeople_${style.region}`) : []),
      ...(style?.places ?? []).flatMap((place) => words(`place_${place}`, `people_${place}`)),
    ].join(' ')
    const tags = pieceTags(piece.style, piece.tags)
    const tagText = [
      ...piece.moods.flatMap((mood) => [mood, ...words(`mood_${mood}`)]),
      ...piece.uses.flatMap((use) => [use, ...words(`use_${use}`)]),
      ...tags.flatMap((tag) => [tag, ...words(`tag_${tag}`)]),
      ...piece.instruments.flatMap((instrument) => words(`instrument_${instrument}`)),
      ...(piece.loop ? words('loopsOnly', 'loopBadge') : []),
      ...(piece.collection ? words(`collection_${piece.collection}`) : []),
      ...words(`mode_${modeOf(piece.key)}`),
      piece.key,
      piece.meter,
      ...composerSearchWords(catalog.authors[piece.author] ?? '', texts.composers),
    ].join(' ')
    const description = [texts.descriptions?.[piece.id] ?? '', own?.[1] ?? ''].join(' ')
    ids.push(piece.id)
    const entry: SearchIndex['fields'][number] = [
      normalize(name),
      normalize(styleText),
      normalize(tagText),
      normalize(description),
    ]
    for (const field of [entry[1], entry[2]])
      for (const word of field.split(' ')) if (NO_SPACES.test(word)) known.add(word)
    fields.push(entry)
  }
  return { ids, fields, words: known }
}

/**
 * A query word in a script without spaces, split into the words the library knows, longest
 * first (Chinese "game battle" written without a space → "game", "battle"); what no known
 * word covers stays together. A Latin part of the word is a word of its own ("boss" followed
 * by the Chinese for "battle" → "boss", "battle").
 */
export function splitWord(term: string, known: ReadonlySet<string>): string[] {
  if (!NO_SPACES.test(term) || known.has(term)) return [term]
  const parts: string[] = []
  let at = 0
  for (const match of term.matchAll(NO_SPACES_RUN)) {
    if (match.index > at) parts.push(term.slice(at, match.index))
    at = match.index + match[0].length
    const run = match[0]
    if (known.has(run)) {
      parts.push(run)
      continue
    }
    const chars = [...run]
    let rest = ''
    for (let i = 0; i < chars.length;) {
      let found = ''
      for (let j = chars.length; j > i; j--) {
        const candidate = chars.slice(i, j).join('')
        if (known.has(candidate)) {
          found = candidate
          break
        }
      }
      if (found) {
        if (rest) parts.push(rest)
        rest = ''
        parts.push(found)
        i += [...found].length
      } else rest += chars[i++]
    }
    if (rest) parts.push(rest)
  }
  if (at < term.length) parts.push(term.slice(at))
  return parts
}

/** The words a query asks for: split, filler dropped while another word is left. */
export function queryTerms(index: SearchIndex, query: string): string[] {
  const terms = [
    ...new Set(
      normalize(query)
        .split(' ')
        .filter(Boolean)
        .flatMap((term) => splitWord(term, index.words)),
    ),
  ]
  const kept = terms.filter((term) => !FILLER.has(term))
  return kept.length ? kept : terms
}

function matches(field: string, term: string, anywhere: boolean): boolean {
  return anywhere ? field.includes(term) : ` ${field}`.includes(` ${term}`)
}

/** a query's words with the words that stand for them (a lexicon position), filler left out */
function withoutFiller(positions: readonly (readonly string[])[]): string[][] {
  const words = positions.map((alts) => [...new Set(alts.map(normalize).filter(Boolean))])
  const kept = words.filter((alts) => !alts.some((alt) => FILLER.has(alt)))
  return kept.length ? kept : words
}

/** a piece's score for every position, each its best alternative's; -1 when one has none */
function scoreOf(fields: SearchIndex['fields'][number], positions: readonly string[][]): number {
  let score = 0
  for (const alts of positions) {
    let best = 0
    for (const term of alts) {
      const anywhere = NO_SPACES.test(term)
      fields.forEach((field, i) => {
        if (best < WEIGHTS[i]! && matches(field, term, anywhere)) best = WEIGHTS[i]!
      })
    }
    if (!best) return -1
    score += best
  }
  return score
}

/**
 * The ids of the pieces every word of `query` matches, best first; all for an empty query.
 * Then the pieces that every one of the query's lexicon `positions` (filler left out)
 * matches through one of its words or English concepts (docs/spec/libraries.md, 9, Search
 * in any language), ranked the same way among themselves.
 */
export function searchPieces(
  index: SearchIndex,
  query: string,
  positions: readonly (readonly string[])[] = [],
): string[] {
  const terms = queryTerms(index, query)
  if (!terms.length) return [...index.ids]
  // the words together and whole, as a field says them ("game over", not "game overworld")
  const phrase =
    terms.length > 1 && !terms.some((term) => NO_SPACES.test(term)) ? terms.join(' ') : ''
  const words = terms.map((term) => [term])
  const alternatives = positions.length ? withoutFiller(positions) : []
  const own: { id: string; score: number; order: number }[] = []
  const more: typeof own = []
  index.fields.forEach((fields, order) => {
    let score = scoreOf(fields, words)
    if (score >= 0) {
      if (phrase && fields.some((field) => ` ${field} `.includes(` ${phrase} `)))
        score += WEIGHTS[0]
      own.push({ id: index.ids[order]!, score, order })
    } else if (alternatives.length) {
      const extra = scoreOf(fields, alternatives)
      if (extra >= 0) more.push({ id: index.ids[order]!, score: extra, order })
    }
  })
  const ranked = (list: typeof own) =>
    list.sort((a, b) => b.score - a.score || a.order - b.order).map((entry) => entry.id)
  return [...ranked(own), ...ranked(more)]
}
