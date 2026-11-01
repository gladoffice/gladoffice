// SPDX-License-Identifier: Apache-2.0
// Every path of the style site (docs/spec/styles-site.md, URLs, Browsing the styles): pure,
// shared by the pages and the browser island. The site moves under a prefix by `SITE_BASE`.

/** where the site lives on its origin, beside the app (docs/spec/styles-site.md, URLs) */
export const SITE_BASE = '/styles/'

/** styles to a page of Home */
export const PAGE_SIZE = 48

/** a path under the site's base: `site('f/x.css')` */
export const site = (path = '') => `${SITE_BASE}${path.replace(/^\//, '')}`

/** a language's home: English at the base, others under their code */
export const langRoot = (lang: string) => site(lang === 'en' ? '' : `${lang}/`)

/** a page's path: Home, or a style */
export const pagePath = (lang: string, style?: string) =>
  style ? `${langRoot(lang)}${style}` : langRoot(lang)

/** the calendar of occasions (Today's style, The calendar) */
export const calendarPath = (lang: string) => `${langRoot(lang)}calendar`

/** Home's page `n` (1: Home itself) */
export const listPath = (lang: string, n: number) =>
  n <= 1 ? langRoot(lang) : `${langRoot(lang)}page/${n}`

/** a sub-category's page (Sub-category page): `c/` keeps it apart from the style ids */
export const subPath = (lang: string, family: string, sub: string) =>
  `${langRoot(lang)}c/${family}/${sub}`

/** the number of Home's pages for `count` styles */
export const pageCount = (count: number) => Math.max(1, Math.ceil(count / PAGE_SIZE))

/** the temperament axes of the mood filter, in the picker's order */
export const AXES = [
  'luminance',
  'nature',
  'fidelity',
  'intensity',
  'maturity',
  'boldness',
  'sweetness',
  'era',
] as const
export type Axis = (typeof AXES)[number]

/** What Home's browser shows: every field optional but the page. */
export interface BrowseState {
  q?: string
  family?: string
  /** a sub-category's own segment, under `family` */
  sub?: string
  era?: string
  region?: string
  use?: string
  /** at most this complexity, 1–5 */
  complexity?: number
  /** −2…2 per axis; absent: any */
  mood?: Partial<Record<Axis, number>>
  page: number
}

/** whether a state narrows the list (a page number alone does not) */
export function isFiltering(state: BrowseState): boolean {
  return (
    !!state.q?.trim() ||
    !!state.family ||
    !!state.era ||
    !!state.region ||
    !!state.use ||
    state.complexity !== undefined ||
    Object.values(state.mood ?? {}).some((v) => !!v)
  )
}

/**
 * The query string of a state (no leading '?'), parameters in a fixed order, ids only; a
 * sub-category is its page's path, not a parameter.
 */
function browseQuery(state: BrowseState): string {
  const p = new URLSearchParams()
  if (state.q?.trim()) p.set('q', state.q.trim())
  if (state.family && !state.sub) p.set('family', state.family)
  if (state.era) p.set('era', state.era)
  if (state.region) p.set('region', state.region)
  if (state.use) p.set('use', state.use)
  if (state.complexity !== undefined) p.set('complexity', String(state.complexity))
  const mood = AXES.filter((a) => state.mood?.[a]).map((a) => `${a}:${state.mood![a]}`)
  if (mood.length) p.set('mood', mood.join(','))
  if (state.page > 1) p.set('page', String(state.page))
  return p.toString().replace(/%3A/g, ':').replace(/%2C/g, ',')
}

/** the static page a state belongs on: a sub-category's (`<family>/<sub>`), or Home's ('') */
export const pageKey = (state: BrowseState) =>
  state.family && state.sub ? `${state.family}/${state.sub}` : ''

/**
 * The address of a state: unfiltered, Home's static page (`/page/3`); with a sub-category,
 * its page with the other filters in the query (`/c/painting/oil?era=1920s`); else Home with
 * the filters in the query (`/?era=1920s&page=2`).
 */
export function browseUrl(lang: string, state: BrowseState): string {
  if (!isFiltering(state)) return listPath(lang, state.page)
  const query = browseQuery(state)
  const base = state.family && state.sub ? subPath(lang, state.family, state.sub) : langRoot(lang)
  return `${base}${query ? `?${query}` : ''}`
}

const int = (value: string | null, min: number, max: number) => {
  if (value === null || !/^-?\d+$/.test(value)) return undefined
  const n = Number(value)
  return n >= min && n <= max ? n : undefined
}

/**
 * A state from an address: a sub-category page's family and sub-category (else the query's,
 * as older addresses hold them), the query's filters, and the page from `page=` when
 * filtering, else from the static path (`/page/3`). Unknown values are dropped by the caller
 * (`known`).
 */
export function readBrowse(pathname: string, search: string): BrowseState {
  const p = new URLSearchParams(search)
  const state: BrowseState = { page: 1 }
  const text = (key: string) => p.get(key)?.trim() || undefined
  const q = text('q')
  if (q) state.q = q
  const own = /\/c\/([\w-]+)\/([\w-]+)\/?$/.exec(pathname)
  const family = own ? own[1] : text('family')
  if (family) {
    state.family = family
    const sub = own ? own[2] : text('sub')
    if (sub) state.sub = sub
  }
  for (const key of ['era', 'region', 'use'] as const) {
    const value = text(key)
    if (value) state[key] = value
  }
  const complexity = int(p.get('complexity'), 1, 5)
  if (complexity !== undefined) state.complexity = complexity
  const mood: Partial<Record<Axis, number>> = {}
  for (const part of (p.get('mood') ?? '').split(',')) {
    const [axis, value] = part.split(':')
    const v = int(value ?? null, -2, 2)
    if ((AXES as readonly string[]).includes(axis ?? '') && v) mood[axis as Axis] = v
  }
  if (Object.keys(mood).length) state.mood = mood
  if (isFiltering(state)) state.page = int(p.get('page'), 1, 100000) ?? 1
  else state.page = int(/\/page\/(\d+)\/?$/.exec(pathname)?.[1] ?? null, 1, 100000) ?? 1
  return state
}

/**
 * A family's link from a style page or a tab: the static page where the family starts, with
 * the filter for the browser and the family's anchor for a reader without JavaScript.
 */
export const familyLink = (lang: string, family: string, startPage: number) =>
  `${listPath(lang, startPage)}?${browseQuery({ family, page: 1 })}#f-${family}`

/** a facet's link from a style page: Home with that one filter */
export const facetLink = (lang: string, facet: 'era' | 'region' | 'use', id: string) =>
  browseUrl(lang, { [facet]: id, page: 1 })
