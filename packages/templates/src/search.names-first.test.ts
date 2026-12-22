// SPDX-License-Identifier: MIT
// Names first over the real catalogue (docs/spec/editors/design.md, Templates › Names first;
// docs/spec/libraries.md, 10, Search order): the gallery's search, `searchCatalog`, against
// the engine's own order, for queries of every kind.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { TemplateMeta } from '@gladoffice/artboard/model'
import {
  catalogCategories,
  getCatalogSearch,
  searchCatalog,
} from '@gladoffice/artboard/template-search'
import { expectBudget } from '../../../tools/testing/perf-gate.mjs'
import { CATEGORY_SYNONYMS } from './category-synonyms'

const here = fileURLToPath(new URL('.', import.meta.url))
const json = <T>(...path: string[]): T => JSON.parse(readFileSync(join(here, ...path), 'utf8')) as T
const files = readdirSync(join(here, 'catalog'))
const categories = files.filter((f) => /^[a-z-]+\.json$/.test(f)).map((f) => f.slice(0, -5))
const metas = categories.flatMap((c) => json<TemplateMeta[]>('catalog', `${c}.json`))
const byId = new Map(metas.map((m) => [m.id, m]))
const namesFiles = new Map<string, Record<string, string>>()
const library = {
  index: metas.map(({ id, category }) => ({ id, category })),
  categories,
  loadCategory: async (category: string) => json<TemplateMeta[]>('catalog', `${category}.json`),
  loadSearchResources: async (category: string) => ({
    ...json<object>('search', `${category}.json`),
    categoryTerms: CATEGORY_SYNONYMS,
  }),
  lexiconShards: json<Record<string, number>>('lexicon-shards.json'),
  loadLexicon: async (lang: string, n: number) =>
    json<Record<string, string[]>>('search', `lexicon.${lang}.${n}.json`),
  loadNames: async (category: string, lang: string) => {
    const file = `${category}.${lang}.json`
    if (!files.includes(file)) return {}
    if (!namesFiles.has(file)) namesFiles.set(file, json('catalog', file))
    return namesFiles.get(file)!
  },
}
const all = catalogCategories(library)

// ── the rule, written out independently of the code under test ──────────────────────────
const STOP: Record<string, string> = {
  en: 'the a an of and or to in on for with by at from',
  fr: 'le la les l un une des de du d et ou a au aux en pour par sur avec',
  es: 'el la los las un una unos unas de del y o a al en con por para',
}
const CJK = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}ー'
const UNSPACED = new RegExp(`[${CJK}]`, 'u')
const LATIN = '\\p{Script=Latin}\\p{Script=Greek}\\p{Script=Cyrillic}\\p{Nd}'
/** lower case, no diacritics or punctuation, a space wherever CJK meets Latin or a digit */
const fold = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}\s]+/gu, ' ')
    .replace(new RegExp(`(?<=[${CJK}])(?=[${LATIN}])|(?<=[${LATIN}])(?=[${CJK}])`, 'gu'), ' ')
    .trim()
const stop = (lang: string) => new Set(`${STOP[lang] ?? ''} ${STOP.en}`.split(' '))
/** the template's name in the interface language's names file */
const fileName = (meta: TemplateMeta, lang: string): string | undefined =>
  lang === 'en'
    ? undefined
    : [...namesFiles.entries()].find(
        ([name, names]) => name.endsWith(`.${lang}.json`) && names[meta.id],
      )?.[1][meta.id]
/** the template's names: its name, its English name and its names in the interface language */
const namesOf = (meta: TemplateMeta, lang: string): string[] =>
  [
    meta.name,
    meta.i18n?.en?.name,
    ...(lang === 'en' ? [] : [fileName(meta, lang), meta.i18n?.[lang]?.name]),
  ].filter((name): name is string => !!name)
/**
 * 3 exact, 2 prefix at a word boundary (inside a CJK run, any character), 1 every content word
 * whole (a CJK word of two characters or more: anywhere in a CJK run), else 0
 */
function tier(
  meta: TemplateMeta,
  query: string,
  lang: string,
  names = namesOf(meta, lang),
): number {
  const q = fold(query)
  const content = q.split(' ').filter((w) => w && !stop(lang).has(w))
  if ([...q].length < 2 || !content.length) return 0
  let best = 0
  for (const name of names.map(fold)) {
    const own = name.split(' ')
    const holds = (w: string) =>
      own.includes(w) || (UNSPACED.test(w) && [...w].length > 1 && name.includes(w))
    const next = [...name.slice(q.length)][0] ?? ''
    const t =
      name === q
        ? 3
        : name.startsWith(`${q} `) ||
            (name.startsWith(q) && UNSPACED.test([...q].pop()!) && UNSPACED.test(next))
          ? 2
          : content.every(holds)
            ? 1
            : 0
    best = Math.max(best, t)
  }
  return best
}
/**
 * The templates the interface language's names file names that the search did not find: added
 * in their name tier, after the found ones, in the catalogue's order
 */
const added = (engine: string[], query: string, lang: string) => {
  const found = new Set(engine)
  return metas
    .filter(
      (m) => !found.has(m.id) && fileName(m, lang) && tier(m, query, lang, [fileName(m, lang)!]),
    )
    .map((m) => m.id)
}
const expectedOrder = (engine: string[], query: string, lang: string) =>
  [...engine, ...added(engine, query, lang)]
    .map((id, at) => ({ id, at, tier: tier(byId.get(id)!, query, lang) }))
    .sort((a, b) => b.tier - a.tier || a.at - b.at)
    .map(({ id }) => id)

/** [query, interface language, the template expected first (when the rule names one)] */
const TABLE: [string, string, string?][] = [
  // short queries: whole words only; one letter and stop words keep the engine's order
  ['a', 'en'],
  ['an', 'en'],
  ['the', 'en'],
  ['of the', 'en'],
  ['cat', 'en'],
  ['car', 'en'],
  ['pet', 'en'],
  ['pet', 'fr'],
  ['art', 'en'],
  ['map', 'en'],
  ['sun', 'en'],
  ['tea', 'en'],
  ['red', 'en'],
  // exact and multi-word names
  ['The Lantern Below', 'en', 'presentation-the-lantern-below-g35380'],
  ['the lantern below', 'en', 'presentation-the-lantern-below-g35380'],
  ['Lantern Below', 'en', 'presentation-the-lantern-below-g35380'],
  ['A Paper Promise', 'en', 'presentation-a-paper-promise-t194'],
  ['paper promise', 'en'],
  ['Hikari Epiphany Market', 'en', 'website-hikari-epiphany-market-g32117'],
  ['seoul cat', 'en'],
  ['birthday party', 'en'],
  ['wedding invitation', 'en'],
  ['pitch deck', 'en'],
  // names in the interface language, typed in it
  ['La lanterne des profondeurs', 'fr', 'presentation-the-lantern-below-g35380'],
  ['Une promesse en papier', 'fr', 'presentation-a-paper-promise-t194'],
  ['Promesa de papel', 'es', 'presentation-a-paper-promise-t194'],
  ['纸上的承诺', 'zh', 'presentation-a-paper-promise-t194'],
  ['紙上的承諾', 'zh-TW', 'presentation-a-paper-promise-t194'],
  ['紙に託す約束', 'ja', 'presentation-a-paper-promise-t194'],
  ['종이에 담은 약속', 'ko', 'presentation-a-paper-promise-t194'],
  ['地底的灯笼', 'zh', 'presentation-the-lantern-below-g35380'],
  // a base name in another language than English: its English name counts (review, 2026-12-02)
  ['Reed Window Courtyard', 'en', 'website-wei-chuang-xiao-yuan-g31798'],
  ['reed', 'en'],
  // Latin next to CJK is a word boundary (review, 2026-12-02)
  ['Forma 採用', 'ja'],
  ['Studio Forma採用案内', 'ja'],
  ['Pan Mueang 青瓷', 'zh-TW'],
  ['红 海报', 'zh'],
  // CJK of one and two characters
  ['爱', 'zh'],
  ['生日', 'zh'],
  ['猫', 'ja'],
  ['履歴書', 'ja'],
  ['생일', 'ko'],
  // typos and words no name holds
  ['birthdya', 'en'],
  ['weding invitation', 'en'],
  ['zzqxw', 'en'],
]

describe('names first over the real catalogue', () => {
  it.each(TABLE)('%s (%s)', async (query, lang, first) => {
    const ids = await searchCatalog(library, query, lang, all)
    const engine = (await getCatalogSearch(library, all)).search(query)
    // the same templates as the engine's and those the interface language's names file names
    expect([...ids].sort()).toEqual([...engine, ...added(engine, query, lang)].sort())
    // the named ones first (exact, then a prefix at a word boundary, then every word whole),
    // every other template in the engine's order
    expect(ids).toEqual(expectedOrder(engine, query, lang))
    // the named template first, also by a name of the names files the search index does not hold
    if (first) expect(ids[0]).toBe(first)
    // a query of one character or of stop words alone keeps the engine's order
    if ([...fold(query)].length < 2 || ['an', 'the', 'of the'].includes(query))
      expect(ids).toEqual(engine)
  })

  it('a name typed in the interface language finds its template', async () => {
    const promise = 'presentation-a-paper-promise-t194'
    for (const [query, lang] of [
      ['Promesa de papel', 'es'],
      ['紙に託す約束', 'ja'],
      ['종이에 담은 약속', 'ko'],
      ['紙上的承諾', 'zh-TW'],
    ] as const) {
      expect((await searchCatalog(library, query, lang, all))[0], query).toBe(promise)
      // a names file of another language than the interface's adds nothing
      const engine = (await getCatalogSearch(library, all)).search(query)
      expect([...(await searchCatalog(library, query, 'fr', all))].sort(), query).toEqual(
        [...engine].sort(),
      )
    }
  })

  it('a short query never puts a name holding it only inside a word first', async () => {
    for (const [query, lang] of [
      ['cat', 'en'],
      ['car', 'en'],
      ['pet', 'fr'],
      ['art', 'en'],
    ] as const) {
      const ids = await searchCatalog(library, query, lang, all)
      const top = byId.get(ids[0]!)!
      const holds = (meta: TemplateMeta) =>
        namesOf(meta, lang).some((name) => fold(name).split(' ').includes(query))
      // a name holding the word whole comes first when the search found one; else the search's first
      if (ids.some((id) => holds(byId.get(id)!)))
        expect(holds(top), `${query}: ${top.name}`).toBe(true)
      else expect(ids[0], query).toBe((await getCatalogSearch(library, all)).search(query)[0])
    }
  })
})

// the gallery searches on every keystroke: names first must cost little once its index is built
describe('names first, time', () => {
  it('a warm query costs at most 10 ms of names first', async () => {
    const engine = await getCatalogSearch(library, all)
    const { templateNamesFirst } = await import('@gladoffice/artboard/search/names-first')
    const namesFirst = templateNamesFirst(metas)
    for (const [lang, queries] of [
      ['en', ['a', 'car', 'pitch deck', 'tea']],
      ['zh', ['生日', '婚礼请柬', 'car']],
    ] as const) {
      namesFirst(['x', 'y'], 'warm up', lang)
      for (const query of queries) {
        const ids = engine.search(query)
        // the best of seven: a loaded machine's pauses are not the code's
        let each = Infinity
        for (let i = 0; i < 7; i++) {
          const started = performance.now()
          namesFirst(ids, query, lang)
          each = Math.min(each, performance.now() - started)
        }
        expectBudget(expect, `${query} (${lang}, ${ids.length} results), ms`, each, 10)
      }
    }
  })
})
