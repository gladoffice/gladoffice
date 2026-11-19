// SPDX-License-Identifier: Apache-2.0
/**
 * The library view's address parameters (docs/spec/music-library.md, Links): one view, one
 * `#/music-library?<parameters>` address. Pure: the view and the shell both use it.
 */
import type { LibraryCatalog } from './catalog'
import { LENGTH_BANDS, TEMPO_BANDS, styleMap, valuesOf } from './facets'
import { LIBRARY_SORTS, type LibrarySort } from './sort'

/** The listed facets, in the address's order; each a list of values. */
const LISTS = ['mood', 'use', 'tag', 'instrument', 'place', 'author', 'tempo', 'length'] as const
type ListFacet = (typeof LISTS)[number]

export interface LibraryView extends Record<ListFacet, string[]> {
  q: string
  /** the left column: a style id, a group or a region; null is All music */
  style: string | null
  loop: boolean
  sort: LibrarySort
}

/** A new viewer's view: All music on Popularity (owner, 2026-10-26). */
export const DEFAULT_VIEW: Readonly<LibraryView> = Object.freeze({
  q: '',
  style: null,
  mood: [],
  use: [],
  tag: [],
  instrument: [],
  place: [],
  author: [],
  tempo: [],
  length: [],
  loop: false,
  sort: 'popularity',
})

/** The values a catalogue has, so an address cannot name anything else. */
type LibraryValues = Record<'style' | Exclude<ListFacet, 'tempo' | 'length'>, Set<string>>

export function libraryValues(catalog: LibraryCatalog): LibraryValues {
  const styles = styleMap(catalog)
  const values: LibraryValues = {
    style: new Set(catalog.styles.flatMap((s) => [s.id, s.group, ...(s.region ? [s.region] : [])])),
    mood: new Set(),
    use: new Set(),
    tag: new Set(),
    instrument: new Set(),
    place: new Set(),
    author: new Set(),
  }
  for (const piece of catalog.pieces)
    for (const facet of ['mood', 'use', 'tag', 'instrument', 'place', 'author'] as const)
      for (const value of valuesOf(piece, facet, styles, catalog.authors)) values[facet].add(value)
  return values
}

// ':' stays readable in style ids (`classical:baroque`); ',' separates list values
const encode = (text: string) => encodeURIComponent(text).replace(/%20/g, '+').replace(/%3A/g, ':')
function decode(text: string): string | null {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '))
  } catch {
    return null
  }
}

/** The parameters after `?`, without the defaults; '' for the default view. */
export function encodeLibraryView(view: Readonly<LibraryView>): string {
  const parts: string[] = []
  const q = view.q.trim()
  if (q) parts.push(`q=${encode(q)}`)
  if (view.style) parts.push(`style=${encode(view.style)}`)
  for (const facet of LISTS)
    if (view[facet].length) parts.push(`${facet}=${[...view[facet]].sort().map(encode).join(',')}`)
  if (view.loop) parts.push('loop=1')
  if (view.sort !== DEFAULT_VIEW.sort) parts.push(`sort=${view.sort}`)
  return parts.join('&')
}

/**
 * A view from the parameters after `?`. Unknown parameters and values are ignored; with
 * `known`, so are styles and values the catalogue does not have.
 */
export function decodeLibraryView(params: string, known?: LibraryValues): LibraryView {
  const view: LibraryView = {
    ...DEFAULT_VIEW,
    ...Object.fromEntries(LISTS.map((facet) => [facet, []])),
  }
  const fixed: Partial<Record<ListFacet, ReadonlySet<string>>> = {
    tempo: new Set(TEMPO_BANDS),
    length: new Set(LENGTH_BANDS),
  }
  for (const part of params.replace(/^\?/, '').split('&')) {
    const at = part.indexOf('=')
    const name = at < 0 ? part : part.slice(0, at)
    const raw = at < 0 ? '' : part.slice(at + 1)
    if (name === 'q') view.q = decode(raw)?.trim() ?? ''
    else if (name === 'style') {
      const style = decode(raw)
      if (style && (!known || known.style.has(style))) view.style = style
    } else if (name === 'loop') view.loop = raw === '1'
    else if (name === 'sort') {
      if ((LIBRARY_SORTS as readonly string[]).includes(raw)) view.sort = raw as LibrarySort
    } else if ((LISTS as readonly string[]).includes(name)) {
      const facet = name as ListFacet
      const allowed = fixed[facet] ?? (known ? known[facet as keyof LibraryValues] : undefined)
      const values = raw
        .split(',')
        .map(decode)
        .filter((value): value is string => !!value)
        .filter((value) => !allowed || allowed.has(value))
      view[facet] = [...new Set(values)].sort()
    }
  }
  return view
}
