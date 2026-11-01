// SPDX-License-Identifier: Apache-2.0
// What the Design panel, the picker and the gallery's Style filter need from stylepick's
// picker data (docs/spec/stylepick.md §7.1; docs/spec/editors.md, Style picker, Design panel).
// Artboard never imports stylepick: the host passes a service, and these types mirror
// the picker entry's structurally.
import type { DesignItems } from '../restyle/service'
import type { StylePreviewService } from './previews'
import type { DesignItem, StyleItem } from '../types'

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

/** a chosen style: its id, and its name for display (the gallery's Style filter chip) */
export interface StyleChoice {
  id: string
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
  /**
   * a design item's option ids: the current one first, then (with a style id) for colour
   * the style's own and the rest by fit, or (without) the rest by popularity
   */
  optionsFor(item: DesignItem, current?: { id?: string; items?: DesignItems }): string[]
  /** an option's name in the data's language ("From the style" for `from-style:` colours) */
  optionName(item: StyleItem, id: string): string
  startSession(seed: number): StyleSession
}

/** one style's search terms (names, aliases, keywords) */
export interface StyleSearchDoc {
  id: string
  terms: string[]
}

export const STYLE_PROMPT_KINDS = ['deck', 'poster', 'site', 'doc', 'social', 'card'] as const
export type StylePromptKind = (typeof STYLE_PROMPT_KINDS)[number]

/** The picker as the host provides it: data loaded on first use, never with the editor. */
export interface StylePickerService {
  /** Markdown reference, loaded only on a copy or AI tool request. */
  prompt(
    style: string,
    options: { lang: string; purpose: 'user' | 'ai'; kind?: StylePromptKind },
  ): Promise<string>
  /** the browse data of `locale` (English where there is none) */
  browse(locale: string): Promise<StyleBrowse>
  /**
   * style id → name in `locale` (English where there is none): a small file of its own,
   * for a template preview's Style row, without the browse data (shell.md, Preview facts)
   */
  styleNames(locale: string): Promise<Record<string, string>>
  /** the search chunk of `locale`, fetched on the first keystroke */
  searchDocs(locale: string): Promise<StyleSearchDoc[]>
  /**
   * a style's short description in `locale`, or undefined when the language or the style has
   * none (stylepick.md 7.2); fetched when a card is first hovered or focused
   */
  description?(style: string, locale: string): Promise<string | undefined>
  /** a style picture's URL; with `thumb` its 600×400 thumbnail */
  pictureUrl(name: string, options?: { thumb?: boolean }): string
  /** live previews (a worker with the engine), created on first use */
  previews?(): StylePreviewService
}
