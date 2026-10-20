// SPDX-License-Identifier: Apache-2.0
// A stand-in for stylepick's picker data in unit tests: eight styles with names in
// English and Chinese, facets and pictures, and the browse functions over them.
import type { StyleService } from '../restyle/service'
import { STYLE_ITEMS, type StyleItem } from '../types'
import {
  STYLE_AXES,
  type StyleAxis,
  type StyleBrowse,
  type StyleCard,
  type StylePickerService,
  type StyleSearchDoc,
} from './types'

const T = (v: Partial<Record<StyleAxis, number>>) =>
  Object.fromEntries(STYLE_AXES.map((a) => [a, v[a] ?? 0])) as Record<StyleAxis, number>

interface Row {
  id: string
  en: string
  zh: string
  category: string
  era: string[]
  regions: string[]
  uses: string[]
  complexity: number
  temperament: Partial<Record<StyleAxis, number>>
  person?: boolean
  keywords: string[]
}

export const TEST_STYLES: Row[] = [
  {
    id: 'ink-wash',
    en: 'Ink wash',
    zh: '水墨画',
    category: 'painting/east-asian',
    era: ['timeless'],
    regions: ['CN', 'JP'],
    uses: ['culture-arts'],
    complexity: 2,
    temperament: { luminance: 1, nature: -2, intensity: -2 },
    person: true,
    keywords: ['brush', 'sumi'],
  },
  {
    id: 'oil-painting',
    en: 'Oil painting',
    zh: '油画',
    category: 'painting/oil',
    era: ['1800s'],
    regions: ['FR'],
    uses: ['culture-arts', 'wedding-celebration'],
    complexity: 4,
    temperament: { luminance: -1, fidelity: -2 },
    person: true,
    keywords: ['canvas', 'impasto'],
  },
  {
    id: 'woodcut',
    en: 'Woodcut',
    zh: '木刻版画',
    category: 'printmaking/relief',
    era: ['1400s-1700s'],
    regions: ['DE'],
    uses: ['culture-arts'],
    complexity: 3,
    temperament: { luminance: -2, boldness: 2 },
    keywords: ['print', 'gouge'],
  },
  {
    id: 'risograph',
    en: 'Risograph',
    zh: '孔版印刷',
    category: 'printmaking/screen',
    era: ['2010s'],
    regions: ['JP', 'US'],
    uses: ['personal', 'festival-holiday'],
    complexity: 2,
    temperament: { intensity: 1, boldness: 1, era: 1 },
    keywords: ['print', 'grain', 'zine'],
  },
  {
    id: 'swiss-grid',
    en: 'Swiss grid',
    zh: '瑞士网格',
    category: 'design-movements/modernism',
    era: ['1960s-1970s'],
    regions: ['CH'],
    uses: ['business', 'education'],
    complexity: 1,
    temperament: { nature: 2, intensity: -1, maturity: -2 },
    keywords: ['helvetica', 'typography'],
  },
  {
    id: 'memphis',
    en: 'Memphis',
    zh: '孟菲斯',
    category: 'design-movements/postmodern',
    era: ['1980s'],
    regions: ['IT'],
    uses: ['children', 'festival-holiday'],
    complexity: 4,
    temperament: { intensity: 2, maturity: 2, boldness: 2, sweetness: -1 },
    keywords: ['squiggle', 'pastel'],
  },
  {
    id: 'vaporwave',
    en: 'Vaporwave',
    zh: '蒸汽波',
    category: 'digital/internet',
    era: ['2010s'],
    regions: ['US'],
    uses: ['personal', 'technology'],
    complexity: 3,
    temperament: { nature: 2, fidelity: 2, era: -1 },
    keywords: ['retro', 'neon', 'aesthetic'],
  },
  {
    id: 'paper-cut',
    en: 'Paper cutting',
    zh: '剪纸',
    category: 'crafts/paper',
    era: ['timeless'],
    regions: ['CN'],
    uses: ['festival-holiday', 'children'],
    complexity: 3,
    temperament: { luminance: 1, boldness: 1, era: -2 },
    keywords: ['red', 'lunar new year', 'scissors'],
  },
]

export function testCards(locale = 'en'): StyleCard[] {
  return TEST_STYLES.map((s) => ({
    id: s.id,
    name: locale.startsWith('zh') ? s.zh : s.en,
    category: s.category,
    facets: {
      era: s.era,
      regions: s.regions,
      uses: s.uses,
      complexity: s.complexity,
      temperament: T(s.temperament),
    },
    pictures: [`${s.id}--still`, `${s.id}--scene`, ...(s.person ? [`${s.id}--person`] : [])],
  }))
}

export function testSearchDocs(locale = 'en'): StyleSearchDoc[] {
  return TEST_STYLES.map((s) => ({
    id: s.id,
    terms: [locale.startsWith('zh') ? s.zh : s.en, s.en, ...s.keywords],
  }))
}

const distance = (a: Record<StyleAxis, number>, b: Record<StyleAxis, number>) =>
  STYLE_AXES.reduce((sum, axis) => sum + (a[axis] - b[axis]) ** 2, 0)

/** every item has three options: `<item>-a`, `-b`, `-c`; a style's default is `-a` */
export const TEST_OPTIONS = ['a', 'b', 'c']

export function testBrowse(locale = 'en'): StyleBrowse {
  const cards = testCards()
  const byId = new Map(cards.map((c) => [c.id, c]))
  const nearest = (id: string) =>
    cards
      .filter((c) => c.id !== id)
      .sort(
        (a, b) =>
          distance(a.facets.temperament, byId.get(id)!.facets.temperament) -
            distance(b.facets.temperament, byId.get(id)!.facets.temperament) ||
          (a.id < b.id ? -1 : 1),
      )
      .map((c) => c.id)
  return {
    listStyles: () => testCards(locale),
    // as stylepick's data: a child's id is its own segment, its styles' category is
    // `<parent>/<child>`
    categoryTree: () => [
      {
        id: 'painting',
        name: 'Painting',
        children: [
          { id: 'east-asian', name: 'East Asian ink' },
          { id: 'oil', name: 'Oil' },
        ],
      },
      {
        id: 'printmaking',
        name: 'Printmaking',
        children: [
          { id: 'relief', name: 'Relief' },
          { id: 'screen', name: 'Screen' },
        ],
      },
      {
        id: 'design-movements',
        name: 'Design movements',
        children: [
          { id: 'modernism', name: 'Modernism' },
          { id: 'postmodern', name: 'Postmodern' },
        ],
      },
      { id: 'digital', name: 'Digital', children: [{ id: 'internet', name: 'Internet' }] },
      { id: 'crafts', name: 'Crafts', children: [{ id: 'paper', name: 'Paper' }] },
    ],
    facetDefs: () => ({
      era: ['1400s-1700s', '1800s', '1960s-1970s', '1980s', '2010s', 'timeless'].map((id) => ({
        id,
        name: id,
      })),
      regions: [
        { id: 'east-asia', name: 'East Asia', codes: ['CN', 'JP', 'KR'] },
        { id: 'europe', name: 'Europe', codes: ['FR', 'DE', 'CH', 'IT'] },
        { id: 'americas', name: 'Americas', codes: ['US'] },
      ],
      uses: ['business', 'children', 'culture-arts', 'festival-holiday', 'personal'].map((id) => ({
        id,
        name: id,
      })),
      complexity: [1, 5],
      axes: STYLE_AXES.map((id) => ({ id, name: id, low: `not ${id}`, high: id })),
    }),
    recommend: ({ current, n }) =>
      (current ? [current.id, ...nearest(current.id)] : cards.map((c) => c.id)).slice(0, n),
    similar: (id, n) => nearest(id).slice(0, n),
    optionsFor: (item) => TEST_OPTIONS.map((o) => `${item}-${o}`),
    optionName: (item, id) => `${item} ${id.split('-').pop()!.toUpperCase()}`,
    startSession: () => {
      let round = 0
      const picks: string[] = []
      return {
        round: () => ({
          a: cards[round * 2]!.pictures[0]!,
          b: cards[round * 2 + 1]!.pictures[0]!,
          axis: STYLE_AXES[round]!,
        }),
        choose: (side) => {
          picks.push(cards[round * 2 + (side === 'a' ? 0 : 1)]!.id)
          round++
        },
        done: () => round >= 3,
        result: (n) =>
          [...picks, ...cards.map((c) => c.id).filter((id) => !picks.includes(id))].slice(0, n),
      }
    },
  }
}

/** the default items of a test style: every item's `-a` option */
export const testDefaults = (): Record<StyleItem, string> =>
  Object.fromEntries(STYLE_ITEMS.map((item) => [item, `${item}-a`])) as Record<StyleItem, string>

export function testPickerService(overrides: Partial<StylePickerService> = {}): StylePickerService {
  const browsers = new Map<string, StyleBrowse>()
  return {
    browse: async (locale) => {
      let browse = browsers.get(locale)
      if (!browse) browsers.set(locale, (browse = testBrowse(locale)))
      return browse
    },
    searchDocs: async (locale) => testSearchDocs(locale),
    pictureUrl: (name, options) => `/pictures/${options?.thumb ? 'thumb/' : ''}${name}.webp`,
    ...overrides,
  }
}

/**
 * An engine for the test styles: every text takes the style's font option as its family
 * (`fonts-a`…), and the document records the style, as the real engine does.
 */
export function testStyleService(calls: { id: string; pages?: number[] }[] = []): StyleService {
  return {
    async resolve(id, items) {
      if (!TEST_STYLES.some((s) => s.id === id)) throw new Error(`Unknown style "${id}"`)
      return { id, version: 1, items: { ...testDefaults(), ...items } }
    },
    async apply(input, style, options) {
      calls.push({ id: style.id, ...(options?.pages ? { pages: options.pages } : {}) })
      const doc = structuredClone(input)
      const refit: string[] = []
      const pages = options?.pages ?? doc.pages.map((_, i) => i)
      for (const i of pages)
        for (const el of doc.pages[i]?.elements ?? [])
          if (el.type === 'text' && el.fontFamily !== `${style.id} ${style.items.fonts}`) {
            el.fontFamily = `${style.id} ${style.items.fonts}`
            refit.push(el.id)
          }
      doc.style = { id: style.id, items: style.items, version: style.version }
      return { doc, refit, reicon: [] }
    },
  }
}
