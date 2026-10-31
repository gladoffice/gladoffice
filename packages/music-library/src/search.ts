// SPDX-License-Identifier: Apache-2.0
/**
 * Search (docs/spec/music-library.md, Library view › Search): names, descriptions, style
 * names, places, regions, moods, uses, instruments, collection, mode, meter and author (a
 * composer by every name it has), in English and
 * in the interface language. Every word must match; a Latin word matches the start of a
 * word, a word in a script without spaces anywhere. Ranked name first, then style and
 * place, then tags, then description; ties keep the catalogue order.
 */
import type { LibraryCatalog } from './catalog'
import { styleLabelKey } from './catalog'
import { composerSearchWords, type ComposerNames } from './composers'
import { modeOf } from './facets'

export interface SearchTexts {
  /** a dictionary key's labels: the English one and the interface language's */
  labels(key: string): readonly string[]
  /** English descriptions (`search.json`) */
  descriptions?: Readonly<Record<string, string>>
  /** names and descriptions in the interface language (`i18n/<lang>.json`) */
  names?: Readonly<Record<string, readonly [string, string]>>
  /** composers' names in the interface language (English and aliases included) */
  composers?: ComposerNames | null
}

const WEIGHTS = [8, 4, 2, 1] as const

export interface SearchIndex {
  ids: string[]
  /** per piece: name, style and place, tags, description */
  fields: [string, string, string, string][]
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

export function buildSearchIndex(catalog: LibraryCatalog, texts: SearchTexts): SearchIndex {
  const styles = new Map(catalog.styles.map((style) => [style.id, style]))
  const words = (...keys: string[]) => keys.flatMap((key) => texts.labels(key))
  const ids: string[] = []
  const fields: SearchIndex['fields'] = []
  for (const piece of catalog.pieces) {
    const style = styles.get(piece.style)
    const own = texts.names?.[piece.id]
    const name = [piece.name, own?.[0] ?? ''].join(' ')
    const styleText = [
      style?.name ?? '',
      ...(style
        ? words(
            styleLabelKey(style),
            style.group === 'classical' ? 'collection_classical' : `group_${style.group}`,
          )
        : []),
      ...(style?.region ? words(`region_${style.region}`, `regionPeople_${style.region}`) : []),
      ...(style?.places ?? []).flatMap((place) => words(`place_${place}`, `people_${place}`)),
    ].join(' ')
    const tags = [
      ...piece.moods.flatMap((mood) => [mood, ...words(`mood_${mood}`)]),
      ...piece.uses.flatMap((use) => [use, ...words(`use_${use}`)]),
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
    fields.push([normalize(name), normalize(styleText), normalize(tags), normalize(description)])
  }
  return { ids, fields }
}

function matches(field: string, term: string, anywhere: boolean): boolean {
  return anywhere ? field.includes(term) : ` ${field}`.includes(` ${term}`)
}

/** The ids of the pieces every word of `query` matches, best first; all for an empty query. */
export function searchPieces(index: SearchIndex, query: string): string[] {
  const terms = [...new Set(normalize(query).split(' ').filter(Boolean))]
  if (!terms.length) return [...index.ids]
  const scored: { id: string; score: number; order: number }[] = []
  index.fields.forEach((fields, order) => {
    let score = 0
    for (const term of terms) {
      const anywhere = NO_SPACES.test(term)
      let best = 0
      fields.forEach((field, i) => {
        if (best < WEIGHTS[i]! && matches(field, term, anywhere)) best = WEIGHTS[i]!
      })
      if (!best) return
      score += best
    }
    scored.push({ id: index.ids[order]!, score, order })
  })
  return scored.sort((a, b) => b.score - a.score || a.order - b.order).map((entry) => entry.id)
}
