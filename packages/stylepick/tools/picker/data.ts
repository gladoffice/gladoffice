// SPDX-License-Identifier: Apache-2.0
/**
 * The picker's per-language data (docs/spec/stylepick.md 7.1): what browse-<lang>.json and
 * search-<lang>.json hold. Written by tools/engine/build-static.ts with the engine's files.
 */
import { ITEMS, type Item } from '../../src/items/types'
import type { Axis, BrowseData, Category, OptionEntry, SearchDoc } from '../../src/picker/types'
import { ROOT, readJson } from '../lib/data'
import { loadItem } from '../lib/items'
import { cmp } from '../../src/picker/browse'
import { toTraditional } from './traditional'

type Names = Record<string, string>
interface Style {
  id: string
  name: Names
  category: string
  era: string[]
  regions: string[]
  uses: string[]
  complexity: number
  temperament: Record<Axis, number>
  tags?: string[]
}
interface Taxon {
  id: string
  name: Names
  children?: Taxon[]
}

const styles = () => readJson<Style[]>('data/styles.json')
const cache = new Map<string, unknown>()
const once = <T>(key: string, f: () => T): T => {
  if (!cache.has(key)) cache.set(key, f())
  return cache.get(key) as T
}
const fileOf = <T>(path: string, fallback: T): T => {
  try {
    return readJson<T>(path)
  } catch {
    return fallback
  }
}

/** A name in `lang`: zh-TW from zh, else the language's own, else English. */
function nameIn(names: Names | undefined, lang: string): string {
  if (!names) return ''
  if (lang === 'zh-TW') return names.zh ? toTraditional(names.zh) : (names.en ?? '')
  return names[lang] ?? names.en ?? ''
}
/** The style catalogue's alternative names in a language (data/names/<lang>.json). */
const altNames = (lang: string) =>
  once(`names-${lang}`, () => fileOf<Record<string, string[]>>(`data/names/${lang}.json`, {}))
const styleName = (s: Style, lang: string) => {
  if (lang === 'en') return s.name.en ?? s.id
  if (lang === 'zh-TW')
    return toTraditional(s.name.zh ?? altNames('zh')[s.id]?.[0] ?? s.name.en ?? s.id)
  return (lang === 'zh' ? s.name.zh : undefined) ?? altNames(lang)[s.id]?.[0] ?? s.name.en ?? s.id
}

const pictures = () =>
  once('pictures', () => {
    const out = new Map<string, string[]>()
    for (const p of readJson<{ id: string; style: string; status: string }[]>(
      'stimuli/manifest.json',
    ))
      if (p.status === 'accepted') out.set(p.style, [...(out.get(p.style) ?? []), p.id])
    // still, scene, person, whatever order the manifest rows were imported in (pack.ts)
    const rank = (id: string) => ['--still', '--scene', '--person'].findIndex((t) => id.endsWith(t))
    for (const ids of out.values()) ids.sort((a, b) => rank(a) - rank(b))
    return out
  })

/** The UN M49 sub-regions the styles' countries fall in, named in the language (data/regions.json). */
function regions(lang: string, used: Set<string>) {
  // names were taken once from the runtime (tools/picker/build-region-names.ts): the
  // files must not change with the ICU of the machine that builds them
  const names =
    readJson<Record<string, Record<string, string>>>('data/region-names.json')[lang] ?? {}
  const groups = readJson<{ regions: Record<string, string[]> }>('data/regions.json').regions
  return Object.entries(groups)
    .filter(([, codes]) => codes.some((c) => used.has(c)))
    .map(([id, codes]) => ({ id, name: names[id] ?? id, codes }))
    .sort((a, b) => cmp(a.id, b.id))
}

export function browseData(lang: string): BrowseData {
  const all = styles()
  const taxonomy = readJson<{ categories: Taxon[]; eras: Taxon[]; uses: Taxon[] }>(
    'data/taxonomy.json',
  )
  const poles = readJson<{ axes: { id: Axis; poles: ({ value: number } & Names)[] }[] }>(
    'data/temperament.json',
  )
  const tree = (t: Taxon[]): Category[] =>
    t.map((c) => ({
      id: c.id,
      name: nameIn(c.name, lang),
      ...(c.children ? { children: tree(c.children) } : {}),
    }))
  // options in popularity order: what an item panel shows with no style (7.1)
  const popular = popularity()
  const options = Object.fromEntries(
    ITEMS.map((item) => [
      item,
      (loadItem<unknown>(item, ROOT) ?? [])
        .map((o): OptionEntry => ({ id: o.id, name: nameIn(o.name, lang), suits: o.suits }))
        .sort(
          (a, b) =>
            (popular.get(`${item}/${b.id}`) ?? 0) - (popular.get(`${item}/${a.id}`) ?? 0) ||
            (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
        ),
    ]),
  ) as Record<Item, OptionEntry[]>
  return {
    lang,
    styles: all.map((s) => ({
      id: s.id,
      name: styleName(s, lang),
      category: s.category,
      facets: {
        era: s.era,
        regions: s.regions,
        uses: s.uses,
        complexity: s.complexity,
        temperament: s.temperament,
      },
      pictures: pictures().get(s.id) ?? [],
    })),
    tree: tree(taxonomy.categories),
    facets: {
      era: tree(taxonomy.eras),
      regions: regions(lang, new Set(all.flatMap((s) => s.regions))),
      uses: tree(taxonomy.uses),
      complexity: [1, 5],
      axes: poles.axes.map((a) => {
        const [low, high] = [a.poles[0]!, a.poles[1]!].map((p) => nameIn(p, lang))
        return { id: a.id, name: `${low} – ${high}`, low: low!, high: high! }
      }),
    },
    options,
    ownColour: nameIn(readJson<{ ownColour: Names }>('data/picker-strings.json').ownColour, lang),
  }
}

type Words = Record<string, string[] | { tr: string[]; extra: string[] }>
type Keywords = { styles: Words; tags?: Words }
const keywordsOf = (entry: Words[string] | undefined) =>
  !entry ? [] : Array.isArray(entry) ? entry : [...entry.tr, ...entry.extra]
const keywordFile = (lang: string) =>
  once(`keywords-${lang}`, () =>
    fileOf<Keywords>(`data/keywords/${lang}.json`, { styles: {} }),
  )

const aliasesOf = () =>
  once('aliases', () => {
    const of = new Map<string, string[]>()
    for (const [alias, id] of Object.entries(readJson<Record<string, string>>('data/aliases.json')))
      of.set(id, [...(of.get(id) ?? []), alias.replace(/-/g, ' ')])
    return of
  })

/** The names of the taxonomy's families and sub-categories, by `family` and `family/sub`. */
const categoryNames = () =>
  once('category-names', () => {
    const out = new Map<string, Names>()
    for (const family of readJson<{ categories: Taxon[] }>('data/taxonomy.json').categories) {
      out.set(family.id, family.name)
      for (const sub of family.children ?? []) out.set(`${family.id}/${sub.id}`, sub.name)
    }
    return out
  })

/**
 * The synonym groups (data/synonyms.json, words per language) each style takes: those with an
 * English word that is a whole word of the style's English name, keywords or aliases.
 */
const synonymsOf = () =>
  once('synonyms', () => {
    const groups = readJson<Record<string, string[]>[]>('data/synonyms.json')
    const keywords = keywordFile('en').styles
    const of = new Map<string, Record<string, string[]>[]>()
    for (const s of styles()) {
      const english = [
        s.name.en ?? s.id,
        ...keywordsOf(keywords[s.id]),
        ...(aliasesOf().get(s.id) ?? []),
      ]
      const words = new Set(english.flatMap((t) => t.toLowerCase().split(/[\s\p{P}]+/u)))
      of.set(
        s.id,
        groups.filter((g) => g.en!.some((w) => words.has(w.toLowerCase()))),
      )
    }
    return of
  })

/**
 * A style's words in one language (docs/spec/editors.md, Style picker): all its keywords in
 * their order, the words of its tags (`keywords/<lang>.json` `tags`) and the names of its
 * family and sub-category.
 */
function wordsIn(s: Style, lang: string): string[] {
  const file = keywordFile(lang)
  const [family] = s.category.split('/')
  return [
    ...keywordsOf(file.styles[s.id]),
    ...(s.tags ?? []).flatMap((t) => keywordsOf(file.tags?.[t])),
    nameIn(categoryNames().get(family!), lang),
    nameIn(categoryNames().get(s.category), lang),
  ]
}

/**
 * One document per style: its names in the language, then its words there (`wordsIn`), then
 * the same in English: name, words and the aliases (earlier ids). Nothing is cut.
 */
export function searchData(lang: string): SearchDoc[] {
  const source = lang === 'zh-TW' ? 'zh' : lang
  const local = (t: string[]) => (lang === 'zh-TW' ? t.map(toTraditional) : t)
  return styles().map((s) => ({
    id: s.id,
    terms: [
      ...new Set(
        [
          ...local([
            styleName(s, lang),
            ...(altNames(source)[s.id] ?? []),
            ...synonymsOf()
              .get(s.id)!
              .flatMap((g) => [...(g[source] ?? []), ...g.en!]),
            ...(source === 'en' ? [] : wordsIn(s, source)),
          ]),
          s.name.en ?? s.id,
          ...wordsIn(s, 'en'),
          ...(aliasesOf().get(s.id) ?? []),
        ].filter(Boolean),
      ),
    ],
  }))
}

/**
 * How often styles choose each option: 4 points as a style's default, 3, 2 and 1 as its
 * alternatives (data/defaults.json), keyed `<item>/<id>`.
 */
function popularity(): Map<string, number> {
  const score = new Map<string, number>()
  for (const lists of Object.values(
    readJson<Record<string, Record<Item, string[]>>>('data/defaults.json'),
  ))
    for (const [item, ids] of Object.entries(lists))
      ids.forEach((id, i) => score.set(`${item}/${id}`, (score.get(`${item}/${id}`) ?? 0) + 4 - i))
  return score
}
