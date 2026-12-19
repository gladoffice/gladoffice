// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import type { NamesIndex } from '@gladoffice/i18n/search-rank'
import { cjkStyleOf, type CjkStyle } from './cjkStyles'
import { HOSTED } from './hosted'

export interface FontInfo {
  /** family name */
  f: string
  /** category: sans | serif | display | handwriting | mono */
  c: 'sans' | 'serif' | 'display' | 'handwriting' | 'mono'
  /** available weights */
  w: number[]
  /** has italics */
  i: boolean
  /** popularity rank (1 = most popular) */
  p: number
  /** language subsets */
  s: string[]
}

/** The families the picker offers: the self-hosted ones but the math font, most popular first */
export const FONT_CATALOG: FontInfo[] = Object.entries(HOSTED)
  .filter(([, h]) => !h.math)
  .map(([f, h]) => ({ f, c: h.category, w: h.weights, i: false, p: h.popularity, s: h.subsets }))
  .sort((a, b) => a.p - b.p)

const byFamily = new Map(FONT_CATALOG.map((f) => [f.f, f]))

export function fontInfo(family: string): FontInfo | undefined {
  return byFamily.get(family)
}

export const FONT_CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'sans', label: 'Sans serif' },
  { id: 'serif', label: 'Serif' },
  { id: 'display', label: 'Display' },
  { id: 'handwriting', label: 'Script' },
  { id: 'mono', label: 'Mono' },
] as const

export interface ScriptFilter {
  id: string
  /** catalog subset names that satisfy this filter */
  subsets: string[]
  /** English label (natural i18n key — translate at render time) */
  label: string
}

/** Writing-system filters; matched against FontInfo.s subsets. */
export const SCRIPT_FILTERS: ScriptFilter[] = [
  { id: 'all', subsets: [], label: 'All scripts' },
  { id: 'latin', subsets: ['latin', 'latin-ext'], label: 'Latin' },
  { id: 'cyrillic', subsets: ['cyrillic', 'cyrillic-ext'], label: 'Cyrillic' },
  { id: 'greek', subsets: ['greek', 'greek-ext'], label: 'Greek' },
  { id: 'arabic', subsets: ['arabic'], label: 'Arabic' },
  { id: 'hebrew', subsets: ['hebrew'], label: 'Hebrew' },
  { id: 'devanagari', subsets: ['devanagari'], label: 'Devanagari' },
  { id: 'thai', subsets: ['thai'], label: 'Thai' },
  { id: 'vietnamese', subsets: ['vietnamese'], label: 'Vietnamese' },
  { id: 'chinese-simplified', subsets: ['chinese-simplified'], label: 'Chinese (Simplified)' },
  // Hong Kong subsets use traditional characters
  {
    id: 'chinese-traditional',
    subsets: ['chinese-traditional', 'chinese-hongkong'],
    label: 'Chinese (Traditional)',
  },
  { id: 'japanese', subsets: ['japanese'], label: 'Japanese' },
  { id: 'korean', subsets: ['korean'], label: 'Korean' },
]

/** Script filter ids whose fonts use the CJK style taxonomy. */
export function isCjkScript(scriptId: string): boolean {
  return scriptId.startsWith('chinese') || scriptId === 'japanese' || scriptId === 'korean'
}

/** Families that render CJK; surfaced when the query contains CJK characters */
export function supportsCjk(info: FontInfo): boolean {
  return info.s.some((s) => s.includes('chinese') || s === 'japanese' || s === 'korean')
}

export interface SearchFontsOptions {
  limit?: number
  /** id from SCRIPT_FILTERS — filters by language subsets */
  script?: string | undefined
  /** CJK style (fonts/cjkStyles) — when set, the western category is ignored */
  cjkStyle?: CjkStyle | undefined
  /** the interface language: a query of its stop words alone names no family */
  lang?: string
  /**
   * false: the popularity order alone. A picker passes whether the names-first code is in
   * (`fontRankReady`), so its list is ordered again once `loadFontRank` brings it.
   */
  namesFirst?: boolean
}

/** the catalogue's family names, indexed on the first search that can name one */
let familyNames: NamesIndex<FontInfo> | undefined

type SearchRank = typeof import('@gladoffice/i18n/search-rank')
/** the names-first order's code, once loaded (`loadFontRank`) */
let rank: SearchRank | undefined
let rankLoad: Promise<boolean> | undefined

/** true once the names-first order's code is in */
export const fontRankReady = (): boolean => rank !== undefined

/**
 * The names-first order's code (@gladoffice/i18n/search-rank), loaded with the picker's first
 * search, not with an editor's first open (quality.md, Budgets): true once it is in, false
 * when its load failed (the next call tries again). Until then `searchFonts` keeps the
 * popularity order alone.
 */
export function loadFontRank(): Promise<boolean> {
  if (rank) return Promise.resolve(true)
  rankLoad ??= import('@gladoffice/i18n/search-rank').then(
    (code) => {
      rank = code
      return true
    },
    () => {
      rankLoad = undefined
      return false
    },
  )
  return rankLoad
}

/**
 * The GladOffice fonts for a query (fonts.md, the picker's search): the families whose name
 * holds it, by popularity, the families the query names first (libraries.md, 10, Search
 * order) once `loadFontRank` has brought that order's code; `limit` cuts after that order.
 */
export function searchFonts(
  query: string,
  category: string,
  o: SearchFontsOptions = {},
): FontInfo[] {
  const limit = o.limit ?? 400
  const q = query.trim().toLowerCase()
  const hasCjkQuery = /[぀-ヿ㐀-鿿가-힯]/.test(query)
  let list = FONT_CATALOG
  if (o.script && o.script !== 'all') {
    const filter = SCRIPT_FILTERS.find((s) => s.id === o.script)
    if (filter) {
      list = list.filter((f) => f.s.some((s) => filter.subsets.includes(s)))
    }
  }
  if (o.cjkStyle) {
    const style = o.cjkStyle
    list = list.filter((f) => cjkStyleOf(f.f) === style)
  } else if (category !== 'all') {
    list = list.filter((f) => f.c === category)
  }
  if (hasCjkQuery) list = list.filter(supportsCjk)
  else if (q) list = list.filter((f) => f.f.toLowerCase().includes(q))
  const lang = o.lang ?? 'en'
  if (rank && o.namesFirst !== false && q && list.length > 1 && rank.namesQuery(q, lang)) {
    familyNames ??= rank.namesIndex(FONT_CATALOG.map((font) => [font, [font.f]] as const))
    list = rank.namesFirst(list, q, familyNames, lang)
  }
  return list.slice(0, limit)
}

/** Sensible starting fonts shown before the user searches (only hosted ones are shown) */
export const FEATURED_FONTS = [
  'Inter',
  'Roboto',
  'Open Sans',
  'Montserrat',
  'Poppins',
  'Lato',
  'Raleway',
  'Playfair Display',
  'Merriweather',
  'Lora',
  'DM Serif Display',
  'Libre Baskerville',
  'Oswald',
  'Bebas Neue',
  'Anton',
  'Archivo Black',
  'Abril Fatface',
  'Alfa Slab One',
  'Pacifico',
  'Dancing Script',
  'Caveat',
  'Great Vibes',
  'Satisfy',
  'Lobster',
  'Space Grotesk',
  'Sora',
  'Outfit',
  'Manrope',
  'Work Sans',
  'Josefin Sans',
  'Cormorant Garamond',
  'EB Garamond',
  'Crimson Text',
  'Source Serif 4',
  'JetBrains Mono',
  'Space Mono',
  'IBM Plex Mono',
  'Noto Sans SC',
  'Noto Serif SC',
  'ZCOOL XiaoWei',
  'Ma Shan Zheng',
  'Zhi Mang Xing',
]
