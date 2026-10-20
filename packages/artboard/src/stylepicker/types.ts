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
  /** a level-1 category's id; a child's own segment (its path is `categoryId`, filter.ts) */
  id: string
  name: string
  children?: StyleCategory[]
}

export interface StyleFacetChoice {
  id: string
  name: string
  /** a region group (a UN M49 sub-region): the country codes it holds; a style matches one */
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

/** a "Not sure?" session (stylepick.md §7.1) */
export interface StyleSession {
  /** two pictures (`<style>--still`) to choose between, and the temperament axis asked */
  round(): { a: string; b: string; axis: StyleAxis }
  choose(side: 'a' | 'b'): void
  done(): boolean
  /** the best `n` style ids */
  result(n: number): string[]
}

/** the picker's browse data for one language (stylepick.md §7.1, `browse(file)`) */
export interface StyleBrowse {
  listStyles(): StyleCard[]
  categoryTree(): StyleCategory[]
  facetDefs(): StyleFacetDefs
  /** 12–24 style ids for a document kind (and use), nearest to `current` first */
  recommend(options: { docKind: string; use?: string; current?: StyleChoice; n: number }): string[]
  similar(id: string, n: number): string[]
  /** an item's option ids: the current one, for colour the style's own, then the rest by fit */
  optionsFor(item: StyleItem, current: StyleChoice): string[]
  /** an option's name in the data's language ("From the style" for `from-style:` colours) */
  optionName(item: StyleItem, id: string): string
  startSession(seed: number): StyleSession
}

/** one style's search terms (names, aliases, keywords) */
export interface StyleSearchDoc {
  id: string
  terms: string[]
}

/** The picker as the host provides it: data loaded on first use, never with the editor. */
export interface StylePickerService {
  /** the browse data of `locale` (English where there is none) */
  browse(locale: string): Promise<StyleBrowse>
  /** the search chunk of `locale`, fetched on the first keystroke */
  searchDocs(locale: string): Promise<StyleSearchDoc[]>
  /** a style picture's URL; with `thumb` its 600×400 thumbnail */
  pictureUrl(name: string, options?: { thumb?: boolean }): string
  /** live previews (a worker with the engine), created on first use */
  previews?(): StylePreviewService
  /** the engine, for the gallery (layout fit, documents created with a style) */
  styles?: StyleService
  /**
   * a style's brief for the AI (stylepick.md §8: tone of copy, layout tendency, what to
   * avoid) for a user of `lang` (any interface language: stylepick answers the six it
   * writes briefs in, English with an answer line otherwise); rejects when there is none
   */
  brief?(style: StyleChoice, lang: string): Promise<string>
}
