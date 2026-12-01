// SPDX-License-Identifier: Apache-2.0
// Every path of the style site (docs/spec/styles-site.md, URLs, Browsing the styles): pure,
// shared by the pages and the browser island. The site moves under a prefix by `SITE_BASE`.

/** where the site lives on its origin, beside the app (docs/spec/styles-site.md, URLs) */
export const SITE_BASE = '/styles/'

/** styles to a page of Home */
export const PAGE_SIZE = 48

/** a path under the site's base: `site('f/x.css')` */
export const site = (path = '') => `${SITE_BASE}${path.replace(/^\//, '')}`

/**
 * A language's home: English at the base, others with their code first, `/de/styles/` (URLs;
 * owner, 2026-12-01). The shared files (`site(…)`) stay under the base.
 */
export const langRoot = (lang: string) => (lang === 'en' ? site() : `/${lang}${SITE_BASE}`)

/** a page's path: Home, or a style */
export const pagePath = (lang: string, style?: string) =>
  style ? `${langRoot(lang)}${style}` : langRoot(lang)

/** the calendar of occasions (Today's style, The calendar) */
export const calendarPath = (lang: string) => `${langRoot(lang)}calendar`

/** the visitor's favourite styles (Favourites page): `/favourites`, apart from the style ids */
export const favouritesPath = (lang: string) => `${langRoot(lang)}favourites`

/** Home's page `n` (1: Home itself) */
export const listPath = (lang: string, n: number) =>
  n <= 1 ? langRoot(lang) : `${langRoot(lang)}page/${n}`

/** a family's page `n` (Family page): `c/` keeps it apart from the style ids */
export const familyPath = (lang: string, family: string, n = 1) =>
  `${langRoot(lang)}c/${family}${n > 1 ? `/page/${n}` : ''}`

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
  /** the Favourites page: the visitor's favourite styles (Favourites) */
  favourites?: boolean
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

/** whether a state narrows the list beyond its family and sub-category (its page's own) */
const narrows = (state: BrowseState) => isFiltering({ ...state, family: undefined })

/**
 * The query string of a state (no leading '?'), parameters in a fixed order, ids only; a
 * family and a sub-category are their page's path, not parameters.
 */
function browseQuery(state: BrowseState): string {
  const p = new URLSearchParams()
  if (state.q?.trim()) p.set('q', state.q.trim())
  if (state.era) p.set('era', state.era)
  if (state.region) p.set('region', state.region)
  if (state.use) p.set('use', state.use)
  if (state.complexity !== undefined) p.set('complexity', String(state.complexity))
  const mood = AXES.filter((a) => state.mood?.[a]).map((a) => `${a}:${state.mood![a]}`)
  if (mood.length) p.set('mood', mood.join(','))
  if (state.page > 1) p.set('page', String(state.page))
  return p.toString().replace(/%3A/g, ':').replace(/%2C/g, ',')
}

/**
 * The static page a state belongs on: a sub-category's (`<family>/<sub>`), a family's
 * (`<family>`), or Home's ('').
 */
export const pageKey = (state: BrowseState) =>
  state.favourites
    ? 'favourites'
    : state.family
      ? state.sub
        ? `${state.family}/${state.sub}`
        : state.family
      : ''

/**
 * The address of a state: Home's or a family's static page (`/page/3`, `/c/painting/page/3`)
 * when nothing else narrows it; a sub-category's page (`/c/painting/oil`); with other filters,
 * that page (or Home) with them in the query (`/c/painting?era=1920s&page=2`, `/?era=1920s`).
 */
export function browseUrl(lang: string, state: BrowseState): string {
  const { family, sub } = state
  if (state.favourites) {
    const query = browseQuery({ ...state, family: undefined })
    return `${favouritesPath(lang)}${query ? `?${query}` : ''}`
  }
  if (!narrows(state)) {
    if (!family) return listPath(lang, state.page)
    if (!sub) return familyPath(lang, family, state.page)
  }
  const query = browseQuery(state)
  const base = family
    ? sub
      ? subPath(lang, family, sub)
      : familyPath(lang, family)
    : langRoot(lang)
  return `${base}${query ? `?${query}` : ''}`
}

const int = (value: string | null, min: number, max: number) => {
  if (value === null || !/^-?\d+$/.test(value)) return undefined
  const n = Number(value)
  return n >= min && n <= max ? n : undefined
}

/**
 * A state from an address: a family's or a sub-category's page's family and sub-category
 * (else the query's, as older addresses hold them), the query's filters, and the page from
 * `page=` when other filters narrow it, else from the static path (`/page/3`,
 * `/c/painting/page/3`). Unknown values are dropped by the caller (`known`).
 */
export function readBrowse(pathname: string, search: string): BrowseState {
  const p = new URLSearchParams(search)
  const state: BrowseState = { page: 1 }
  const text = (key: string) => p.get(key)?.trim() || undefined
  const q = text('q')
  if (q) state.q = q
  // the Favourites page: its filters and page in the query
  if (/\/favourites\/?$/.test(pathname)) {
    const read: BrowseState = { ...readBrowse('/', search), favourites: true }
    delete read.family
    delete read.sub
    read.page = int(p.get('page'), 1, 100000) ?? 1
    return read
  }
  const own = /\/c\/([\w-]+)(?:\/page\/\d+|\/([\w-]+))?\/?$/.exec(pathname)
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
  // the path's page number is the state's only on its own static page (Home's or the family's)
  if (narrows(state) || state.sub || (family && !own))
    state.page = int(p.get('page'), 1, 100000) ?? 1
  else state.page = int(/\/page\/(\d+)\/?$/.exec(pathname)?.[1] ?? null, 1, 100000) ?? 1
  return state
}

/** A family's link from a style page, a breadcrumb or a tab: the family's page. */
export const familyLink = (lang: string, family: string) => familyPath(lang, family)

/** a facet's link from a style page: Home with that one filter */
export const facetLink = (lang: string, facet: 'era' | 'region' | 'use', id: string) =>
  browseUrl(lang, { [facet]: id, page: 1 })
