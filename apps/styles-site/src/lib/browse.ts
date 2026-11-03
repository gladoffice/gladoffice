// SPDX-License-Identifier: Apache-2.0
// Home's browser (docs/spec/styles-site.md, Browsing the styles): the index rows, the filters
// (as the app's style picker matches them, packages/artboard/src/stylepicker/filter.ts) and
// the paging. Pure, shared by the build and the island.
import type { Style } from './types'
import { AXES, PAGE_SIZE, type Axis, type BrowseState } from './urls'

/**
 * One style of `browse-<lang>.json`: [id, name in the language, `<family>/<sub>`, eras,
 * region groups, uses (lists joined by ','), complexity 1–5, temperament (eight digits,
 * value + 2, in `AXES` order), still-life picture (`=` for `<id>--still.webp`, else its name, or
 * '' for none), the card's colours (light
 * ground, text, accent, then dark, hex without '#', joined by ',')].
 */
export type Row = [string, string, string, string, string, string, number, string, string, string]

/** a filter's option, as the picker names it */
export interface Choice {
  id: string
  name: string
}
export interface Family extends Choice {
  children: Choice[]
}

/** the option names a page's browser shows, from the picker's data in the page's language */
export interface BrowseDefs {
  families: Family[]
  era: Choice[]
  regions: Choice[]
  uses: Choice[]
  axes: { id: Axis; low: string; high: string }[]
}

const list = (s: string) => (s ? s.split(',') : [])
const rowFamily = (row: Row) => row[2].split('/')[0]!
export const temperamentOf = (row: Row) =>
  Object.fromEntries(AXES.map((a, i) => [a, Number(row[7][i] ?? 2) - 2])) as Record<Axis, number>
export const packTemperament = (t: Partial<Record<string, number>>) =>
  AXES.map((a) => String(Math.max(-2, Math.min(2, Math.round(t[a] ?? 0))) + 2)).join('')

/** whether a row passes the state's filters (the query is matched apart) */
function passes(row: Row, state: BrowseState): boolean {
  if (state.family) {
    const want = state.sub ? `${state.family}/${state.sub}` : state.family
    if (state.sub ? row[2] !== want : rowFamily(row) !== want) return false
  }
  if (state.era && !list(row[3]).includes(state.era)) return false
  if (state.region && !list(row[4]).includes(state.region)) return false
  if (state.use && !list(row[5]).includes(state.use)) return false
  if (state.complexity !== undefined && row[6] > state.complexity) return false
  const mood = state.mood ?? {}
  if (AXES.some((a) => mood[a])) {
    const t = temperamentOf(row)
    for (const a of AXES) {
      const want = mood[a]
      if (!want) continue
      if (want > 0 ? t[a] < want : t[a] > want) return false
    }
  }
  return true
}

/** the rows that pass, in their order */
export const filterRows = (rows: readonly Row[], state: BrowseState) =>
  rows.filter((row) => passes(row, state))

/**
 * The Favourites page's rows (Favourites): the favourites the index knows, newest first (the
 * stored order), that pass the page's filters.
 */
export function favouriteRows(rows: readonly Row[], favourites: readonly string[], state: BrowseState) {
  const byId = new Map(rows.map((row) => [row[0], row]))
  return filterRows(
    favourites.flatMap((id) => {
      const row = byId.get(id)
      return row ? [row] : []
    }),
    { ...state, family: undefined, sub: undefined },
  )
}

/** one page of a list, and the number of pages */
export function pageOf<T>(items: readonly T[], page: number): { items: T[]; pages: number } {
  const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE))
  const at = Math.min(Math.max(1, page), pages)
  return { items: items.slice((at - 1) * PAGE_SIZE, at * PAGE_SIZE), pages }
}

/** the page numbers a pager shows: the first, the last and two around the current, with gaps (0) */
export function pagerNumbers(page: number, pages: number): number[] {
  const want = new Set([1, pages, page - 2, page - 1, page, page + 1, page + 2])
  const out: number[] = []
  for (let n = 1; n <= pages; n++)
    if (want.has(n)) {
      if (out.length && n - out.at(-1)! > 1) out.push(0)
      out.push(n)
    }
  return out
}

/** a sub-category of the browser: its family, id, name in the page's language and styles */
export interface Subcategory {
  family: string
  id: string
  name: string
  count: number
}

/**
 * The sub-categories that have styles, in the taxonomy's order, with their counts, from the
 * styles' `<family>/<sub>` (the index rows' third field, or `Style.category`).
 */
export function subcategories(defs: BrowseDefs, categories: Iterable<string>): Subcategory[] {
  const counts = new Map<string, number>()
  for (const c of categories) counts.set(c, (counts.get(c) ?? 0) + 1)
  return defs.families.flatMap((f) =>
    f.children
      .filter((c) => counts.has(`${f.id}/${c.id}`))
      .map((c) => ({
        family: f.id,
        id: c.id,
        name: c.name,
        count: counts.get(`${f.id}/${c.id}`)!,
      })),
  )
}

/** the families that have styles, in the taxonomy's order, with their counts (Family page) */
export function familiesWithStyles(
  defs: BrowseDefs,
  categories: Iterable<string>,
): { id: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const c of categories) {
    const family = c.split('/')[0]!
    counts.set(family, (counts.get(family) ?? 0) + 1)
  }
  return defs.families
    .filter((f) => counts.has(f.id))
    .map((f) => ({ id: f.id, count: counts.get(f.id)! }))
}

/**
 * The sidebar's open families (Browsing the styles, Layout): the visitor's own choices by
 * family id, opened (true) or, for the chosen family, closed (false). No entry is the default:
 * open when chosen, else closed.
 */
export type OpenChoices = Readonly<Record<string, boolean>>
/** where the choices hold for the browser tab (`sessionStorage`) */
export const OPEN_KEY = 'gladoffice-styles-open'

export const isOpen = (choices: OpenChoices, family: string, chosen: string | undefined) =>
  choices[family] ?? family === chosen

/** the choices after a family's chevron: the other state, kept only when not the default */
export function toggleOpen(choices: OpenChoices, family: string, chosen: string | undefined) {
  const open = !isOpen(choices, family, chosen)
  const out = { ...choices }
  if (open === (family === chosen)) delete out[family]
  else out[family] = open
  return out
}

/** the choices once a family is chosen by its name: open again if it was closed */
export function chooseOpen(choices: OpenChoices, family: string | undefined): OpenChoices {
  if (!family || choices[family] !== false) return choices
  const out = { ...choices }
  delete out[family]
  return out
}

/** the stored choices; none where the storage is blocked or holds something else */
export function readOpen(storage: () => Storage): OpenChoices {
  try {
    const data: unknown = JSON.parse(storage().getItem(OPEN_KEY) ?? '{}')
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {}
    return Object.fromEntries(Object.entries(data).filter(([, v]) => typeof v === 'boolean'))
  } catch {
    return {}
  }
}

export function writeOpen(storage: () => Storage, choices: OpenChoices) {
  try {
    storage().setItem(OPEN_KEY, JSON.stringify(choices))
  } catch {
    // a blocked storage: the choices last for this page
  }
}

/** A state with only the options the page knows (a shared address may be stale). */
export function known(state: BrowseState, defs: BrowseDefs): BrowseState {
  const out: BrowseState = { ...state }
  const family = defs.families.find((f) => f.id === state.family)
  if (!family) {
    delete out.family
    delete out.sub
  } else if (state.sub && !family.children.some((c) => c.id === state.sub)) delete out.sub
  if (state.era && !defs.era.some((c) => c.id === state.era)) delete out.era
  if (state.region && !defs.regions.some((c) => c.id === state.region)) delete out.region
  if (state.use && !defs.uses.some((c) => c.id === state.use)) delete out.use
  return out
}

/** A picture of the picture library, from the site its name says (architecture.md). */
export function pictureAt(sites: readonly string[], name: string, thumb = false): string {
  const match = /^img([1-9]\d*)-/.exec(name)
  const host = sites[match ? Number(match[1]) : 0] ?? sites[0]!
  return `${host}${thumb ? 'thumb/' : ''}${name}`
}

/** a card's style attribute: its style's ground, text and accent in both schemes */
export function swatchOf(colours: string): string {
  const [lg, lt, la, dg, dt, da] = colours.split(',').map((c) => `#${c}`)
  return `--cl-g:${lg};--cl-t:${lt};--cl-a:${la};--cd-g:${dg};--cd-t:${dt};--cd-a:${da}`
}

export { orderStyles } from './order'

/** a card's still-life picture */
export const cardPicture = (st: Style) =>
  (st.pictures.find((p) => p.theme === 'still') ?? st.pictures[0])?.name

/** a card's colours: ground, text and accent of the light set, then the dark */
export const cardColours = (st: Style) =>
  (['light', 'dark'] as const)
    .flatMap((set) => ['ground', 'text', 'accent'].map((r) => st.design[set][r]!.replace('#', '')))
    .join(',')

/** one style's row of the index */
export const rowOf = (st: Style, lang: string): Row => [
  st.id,
  st.names[lang as keyof Style['names']],
  st.category,
  st.facets.era.join(','),
  st.facets.regions.join(','),
  st.facets.uses.join(','),
  st.facets.complexity,
  st.facets.temperament,
  ((pic) => (pic === `${st.id}--still.webp` ? '=' : (pic ?? '')))(cardPicture(st)),
  cardColours(st),
]

/** a row's picture name, or '' */
export const rowPicture = (row: Row) => (row[8] === '=' ? `${row[0]}--still.webp` : row[8])
