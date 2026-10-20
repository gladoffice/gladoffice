// SPDX-License-Identifier: Apache-2.0
// What the Style panel, the picker and the gallery's style bar need from stylepick's
// picker data (docs/spec/stylepick.md §7.1; docs/spec/editors.md, Style panel and picker).
// Artboard never imports stylepick: the host passes a service, and these types mirror
// the picker entry's structurally.
import type { StyleItems, StyleService } from '../restyle/service'
import type { StylePreviewService } from './previews'
import type { StyleItem } from '../types'

export type { StylePreviewService }

/** the eight temperament axes, each −2…2 */
export const STYLE_AXES = [
  'luminance',
  'nature',
  'fidelity',
  'intensity',
  'maturity',
  'boldness',
  'sweetness',
  'era',
] as const
export type StyleAxis = (typeof STYLE_AXES)[number]

export interface StyleFacets {
  era: string[]
  regions: string[]
  uses: string[]
  /** 1 minimal … 5 ornate */
  complexity: number
  temperament: Record<StyleAxis, number>
}

/** one style as the picker lists it */
export interface StyleCard {
  id: string
  /** in the locale asked for (English where it has none) */
  name: string
  /** `<level-1>/<level-2>` */
  category: string
  facets: StyleFacets
  /** `<id>--still`, `<id>--scene`, and `<id>--person` when there is one */
  pictures: string[]
}

export interface StyleCategory {
  id: string
  name: string
  children?: StyleCategory[]
}

export interface StyleFacetChoice {
  id: string
  name: string
  /** a region: the region codes it groups (a style matches its id or one of these) */
  codes?: string[]
}

export interface StyleFacetDefs {
  era: StyleFacetChoice[]
  regions: StyleFacetChoice[]
  uses: StyleFacetChoice[]
  complexity: [number, number]
  axes: { id: StyleAxis; name: string; low: string; high: string }[]
}

/** the style a document has, or a picked one: an id and the items tuned away from it */
export interface StyleChoice {
  id: string
  items?: StyleItems
  /** for display only (the gallery's style bar) */
  name?: string
}

/** a "Not sure?" session (stylepick's core session engine) */
export interface StyleSession {
  /** two pictures (or style ids) to choose between */
  round(): { a: string; b: string }
  choose(side: 'a' | 'b'): void
  done(): boolean
  /** the best `n` style ids */
  result(n: number): string[]
}

/** what the session engine knows of a style's pictures */
export type StyleImageLookup = (
  style: string,
  theme: 'still' | 'scene',
) => { mainHex: string } | null

/** the picker's browse chunk for a locale (stylepick.md §7.1) */
export interface StyleBrowse {
  listStyles(locale: string): StyleCard[]
  categoryTree(locale: string): StyleCategory[]
  facetDefs(locale: string): StyleFacetDefs
  /** 12–24 style ids for a document kind (and use), nearest to `current` first */
  recommend(options: { docKind: string; use?: string; current?: StyleChoice; n: number }): string[]
  similar(id: string, n: number): string[]
  /** an item's option ids for a style, best fit first */
  optionsFor(item: StyleItem, current: StyleChoice): string[]
  startSession(seed: number, imageLookup: StyleImageLookup): StyleSession
  /** an option's name in `locale` (not in §7.1 yet: without it the id is shown) */
  optionName?(item: StyleItem, id: string, locale: string): string
}

/** one style's search terms (names, aliases, keywords) */
export interface StyleSearchDoc {
  id: string
  terms: string[]
}

/** The picker as the host provides it: data loaded on first use, never with the editor. */
export interface StylePickerService {
  /** the browse chunk of `locale` (that locale plus English) */
  browse(locale: string): Promise<StyleBrowse>
  /** the search chunk of `locale`, fetched on the first keystroke */
  searchDocs(locale: string): Promise<StyleSearchDoc[]>
  /** a style picture's URL; with `thumb` its 600×400 thumbnail */
  pictureUrl(name: string, options?: { thumb?: boolean }): string
  /** live previews (a worker with the engine), created on first use */
  previews?(): StylePreviewService
  /** the engine, for the gallery (layout fit, documents created with a style) */
  styles?: StyleService
}
