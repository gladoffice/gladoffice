// SPDX-License-Identifier: Apache-2.0
// A stand-in for `@gladoffice/stylepick/picker` (docs/spec/stylepick.md §7.1), over the
// real catalogue: names from the vocabulary's per-language lists, the category tree, the
// facets, and simple recommend, similar and "Not sure?" rules. See data.ts.
import type {
  StyleBrowse,
  StyleCard,
  StyleSearchDoc,
  StyleSession,
} from '@gladoffice/artboard/style-picker'
import type { StyleItem } from '@gladoffice/artboard/model'
import { AXES, DEFAULTS, PERSON, STYLES, STYLE_BY_ID, TAXONOMY, nameIn, type Axis } from './data'

/** style id → [name, ...aliases] in one language (the vocabulary's lists) */
const nameFiles = import.meta.glob<{ default: Record<string, string[]> }>(
  '../../../../packages/stylepick/data/names/*.json',
)
const itemFiles = import.meta.glob<{
  default: { id: string; name: Record<string, string> }[]
}>(
  '../../../../packages/stylepick/data/items/{colour,fonts,lines,shapes,layout,motion,texture,icons,charts,photos,style-colours}.json',
)

const loadedNames = new Map<string, Record<string, string[]>>()

async function namesFor(locale: string): Promise<Record<string, string[]>> {
  const lang = locale === 'zh-TW' ? 'zh' : locale.split('-')[0]!
  let names = loadedNames.get(lang)
  if (!names) {
    const load = nameFiles[`../../../../packages/stylepick/data/names/${lang}.json`]
    names = load ? (await load()).default : {}
    loadedNames.set(lang, names)
  }
  return names
}

let optionNames: Map<string, Record<string, string>> | undefined
async function loadOptionNames() {
  if (optionNames) return
  const files = await Promise.all(Object.values(itemFiles).map((load) => load()))
  optionNames = new Map(files.flatMap((f) => f.default.map((o) => [o.id, o.name] as const)))
}

const distance = (a: Record<Axis, number>, b: Record<Axis, number>) =>
  AXES.reduce((sum, { id }) => sum + (a[id] - b[id]) ** 2, 0)

/** the uses a document kind is for (stylepick owns the real table) */
const KIND_USES: Record<string, string[]> = {
  deck: ['business', 'education'],
  site: ['technology', 'business', 'fashion-retail'],
  app: ['technology', 'personal'],
  design: ['personal', 'festival-holiday', 'food-drink', 'culture-arts'],
}

function cardOf(id: string, locale: string, names: Record<string, string[]>): StyleCard {
  const s = STYLE_BY_ID.get(id)!
  return {
    id,
    name: names[id]?.[0] ?? (locale.startsWith('zh') ? s.name.zh : s.name.en) ?? s.name.en,
    category: s.category,
    facets: {
      era: s.era ?? [],
      regions: s.regions ?? [],
      uses: s.uses ?? [],
      complexity: s.complexity ?? 3,
      temperament: s.temperament,
    },
    pictures: [`${id}--still`, `${id}--scene`, ...(PERSON.has(id) ? [`${id}--person`] : [])],
  }
}

function session(seed: number): StyleSession {
  // rounds between two styles far apart; each choice pulls the taste towards the chosen
  let state = seed >>> 0 || 1
  const random = () => (state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32
  const taste = Object.fromEntries(AXES.map(({ id }) => [id, 0])) as Record<Axis, number>
  const ROUNDS = 6
  let done = 0
  let pair = { a: '', b: '' }
  const draw = () => {
    const a = STYLES[Math.floor(random() * STYLES.length)]!
    const far = [...STYLES]
      .sort(
        (x, y) => distance(y.temperament, a.temperament) - distance(x.temperament, a.temperament),
      )
      .slice(0, 60)
    const b = far[Math.floor(random() * far.length)]!
    pair = { a: `${a.id}--scene`, b: `${b.id}--scene` }
  }
  draw()
  return {
    round: () => pair,
    choose(side) {
      const chosen = STYLE_BY_ID.get(pair[side].replace(/--\w+$/, ''))!
      for (const { id } of AXES) taste[id] += chosen.temperament[id] / ROUNDS
      done++
      if (done < ROUNDS) draw()
    },
    done: () => done >= ROUNDS,
    result: (n) =>
      [...STYLES]
        .sort(
          (x, y) =>
            distance(x.temperament, taste) - distance(y.temperament, taste) ||
            (x.id < y.id ? -1 : 1),
        )
        .slice(0, n)
        .map((s) => s.id),
  }
}

/** the browse chunk, its names in `locale` loaded first */
export async function browse(locale: string): Promise<StyleBrowse> {
  const [names] = await Promise.all([namesFor(locale), loadOptionNames()])
  const cards = STYLES.map((s) => cardOf(s.id, locale, names))
  const sortNear = (ids: string[], target: Record<Axis, number>) =>
    [...ids].sort(
      (a, b) =>
        distance(STYLE_BY_ID.get(a)!.temperament, target) -
          distance(STYLE_BY_ID.get(b)!.temperament, target) || (a < b ? -1 : 1),
    )
  return {
    listStyles: () => cards,
    categoryTree: (lang) =>
      TAXONOMY.categories.map((c) => ({
        id: c.id,
        name: nameIn(c.name, lang),
        children: (c.children ?? []).map((k) => ({
          id: `${c.id}/${k.id}`,
          name: nameIn(k.name, lang),
        })),
      })),
    facetDefs: (lang) => {
      const regions = [...new Set(STYLES.flatMap((s) => s.regions ?? []))].sort()
      return {
        era: TAXONOMY.eras.map((e) => ({ id: e.id, name: nameIn(e.name, lang) })),
        regions: regions.map((code) => ({
          id: code,
          name: new Intl.DisplayNames([lang], { type: 'region' }).of(code) ?? code,
        })),
        uses: TAXONOMY.uses.map((u) => ({ id: u.id, name: nameIn(u.name, lang) })),
        complexity: [1, 5],
        axes: AXES.map(({ id, poles }) => ({
          id,
          name: id,
          low: lang.startsWith('zh') ? poles[0]!.zh : poles[0]!.en,
          high: lang.startsWith('zh') ? poles[1]!.zh : poles[1]!.en,
        })),
      }
    },
    recommend: ({ docKind, use, current, n }) => {
      const uses = use ? [use] : (KIND_USES[docKind] ?? KIND_USES.design!)
      const fitting = STYLES.filter((s) => s.uses?.some((u) => uses.includes(u))).map((s) => s.id)
      const target = current ? STYLE_BY_ID.get(current.id)?.temperament : undefined
      const ranked = target ? sortNear(fitting, target) : fitting
      // a varied first list: every n-th of those that fit
      const step = target ? 1 : Math.max(1, Math.floor(ranked.length / n))
      return ranked.filter((_, i) => i % step === 0).slice(0, n)
    },
    similar: (id, n) => {
      const self = STYLE_BY_ID.get(id)
      if (!self) return []
      const others = STYLES.filter((s) => s.id !== id)
      const same = others.filter((s) => s.category === self.category).map((s) => s.id)
      const rest = others.filter((s) => s.category !== self.category).map((s) => s.id)
      return [...sortNear(same, self.temperament), ...sortNear(rest, self.temperament)].slice(0, n)
    },
    optionsFor: (item: StyleItem, current) => {
      const list = DEFAULTS[current.id]?.[item] ?? []
      const chosen = current.items?.[item]
      return chosen && !list.includes(chosen) ? [chosen, ...list] : list
    },
    optionName: (_item, id, lang) => {
      const names = optionNames?.get(id)
      return names ? nameIn(names, lang) : id
    },
    startSession: (seed) => session(seed),
  }
}

/** the search chunk: each style's names and aliases in `locale` and English */
export async function searchDocs(locale: string): Promise<StyleSearchDoc[]> {
  const names = await namesFor(locale)
  return STYLES.map((s) => ({
    id: s.id,
    terms: [...(names[s.id] ?? []), s.name.en, ...(locale.startsWith('zh') ? [s.name.zh] : [])],
  }))
}
