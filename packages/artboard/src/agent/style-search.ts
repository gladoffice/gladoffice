// SPDX-License-Identifier: Apache-2.0
// `search_styles` (docs/spec/agent-editors.md, Visual styles and the AI): the picker's own
// search and recommendations, for the AI to find the style ids `restyle_design` takes.
import { buildStyleSearch } from '../stylepicker/search'
import type { StyleChoice, StylePickerService, StyleSearchDoc } from '../stylepicker/types'

/** the languages a query's script points to, most likely first */
function scriptLanguages(query: string): string[] {
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(query)) return ['ja']
  if (/\p{Script=Han}/u.test(query)) return ['zh', 'zh-TW', 'ja']
  if (/\p{Script=Hangul}/u.test(query)) return ['ko']
  const scripts: [RegExp, string][] = [
    [/\p{Script=Thai}/u, 'th'],
    [/\p{Script=Cyrillic}/u, 'ru'],
    [/\p{Script=Arabic}/u, 'ar'],
    [/\p{Script=Hebrew}/u, 'he'],
    [/\p{Script=Devanagari}/u, 'hi'],
  ]
  return scripts.filter(([re]) => re.test(query)).map(([, lang]) => lang)
}

export interface StyleHit {
  id: string
  name: string
  category: string
}

export interface StyleSearchResult {
  styles: StyleHit[]
  /** no query: the picker's recommendations for the document */
  recommended?: true
  /** the document's style id */
  current?: string
  hint?: string
}

const indexes = new WeakMap<StyleSearchDoc[], (query: string) => string[]>()
const searchOf = (docs: StyleSearchDoc[]) => {
  let search = indexes.get(docs)
  if (!search) indexes.set(docs, (search = buildStyleSearch(docs)))
  return search
}

/**
 * `search_styles`: the picker's search in the interface language, then in the languages
 * the query's script points to; without a query the picker's recommendations for the
 * document kind, nearest the current style first.
 */
export async function searchStyles(
  picker: Pick<StylePickerService, 'browse' | 'searchDocs'>,
  input: Record<string, unknown>,
  context: { locale: string; docKind: string; current?: StyleChoice },
): Promise<StyleSearchResult | string> {
  if (input.query !== undefined && typeof input.query !== 'string') return 'query must be text'
  const limit = input.limit === undefined ? 8 : Number(input.limit)
  if (!Number.isInteger(limit) || limit < 1 || limit > 20) return 'limit takes 1-20'
  const query = (input.query ?? '').trim()
  const browse = await picker.browse(context.locale)
  let ids: string[] = []
  if (query) {
    const langs = [context.locale, ...scriptLanguages(query).filter((l) => l !== context.locale)]
    for (const lang of langs) {
      ids = searchOf(await picker.searchDocs(lang).catch(() => []))(query)
      if (ids.length) break
    }
  } else {
    const { docKind, current } = context
    ids = browse.recommend({ docKind, n: limit, ...(current ? { current } : {}) })
  }
  const cards = new Map(browse.listStyles().map((card) => [card.id, card]))
  const styles = ids
    .slice(0, limit)
    .map((id) => cards.get(id))
    .filter((card) => !!card)
    .map(({ id, name, category }) => ({ id, name, category }))
  return {
    styles,
    ...(query ? {} : { recommended: true as const }),
    ...(context.current ? { current: context.current.id } : {}),
    ...(styles.length
      ? {}
      : { hint: 'nothing matched: try fewer or other words, or no query for recommendations' }),
  }
}
