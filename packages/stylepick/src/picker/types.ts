// SPDX-License-Identifier: Apache-2.0
/** The picker's data files (docs/spec/stylepick.md 7.1); the UI mirrors these shapes. */
import type { Item } from '../items/types'

export type Axis =
  'luminance' | 'nature' | 'fidelity' | 'intensity' | 'maturity' | 'boldness' | 'sweetness' | 'era'

export interface Facets {
  era: string[]
  regions: string[]
  uses: string[]
  /** 1 minimal … 5 ornate */
  complexity: number
  temperament: Record<Axis, number>
}

export interface StyleCard {
  id: string
  /** in the file's language (English where it has none) */
  name: string
  /** `<level-1>/<level-2>` */
  category: string
  facets: Facets
  /**
   * `<id>--still`, `<id>--scene`, and `<id>--person` when there is one, each with `img<N>-` in
   * front on picture site N ≥ 1 (`stylePictureFile`); none for a new style still waiting for its
   * pictures
   */
  pictures: string[]
}

export interface Category {
  id: string
  name: string
  children?: Category[]
}

export interface FacetChoice {
  id: string
  name: string
  /** a region group (UN M49 sub-region): the country codes it holds; a style matches one of them */
  codes?: string[]
}

export interface FacetDefs {
  era: FacetChoice[]
  regions: FacetChoice[]
  uses: FacetChoice[]
  complexity: [number, number]
  axes: { id: Axis; name: string; low: string; high: string }[]
}

export interface OptionEntry {
  id: string
  name: string
  suits: { temperament?: Partial<Record<string, number>>; categories?: string[]; avoid?: string[] }
}

/**
 * `<hash>/picker/browse-<lang>.json`, packed (no repeated keys): the entry's `browse` unpacks it.
 * A style: [id, name, category, era, regions, uses, complexity, temperament, pictures], lists
 * joined by ',', temperament as eight digits (value + 2, axes in `AXES` order), pictures 0 for still
 * and scene, 1 for those and a person picture, 2 for none yet; a tenth field lists the picture
 * names, joined by ',', when they are not the plain img0 ones (`img2-<id>--still`…). An option:
 * [id, name, suits].
 */
export interface BrowseFile {
  lang: string
  styles: [string, string, string, string, string, string, number, string, 0 | 1 | 2, string?][]
  tree: Category[]
  facets: FacetDefs
  options: Record<Item, [string, string, OptionEntry['suits']][]>
  ownColour: string
}

/** What `browse` unpacks a browse file into. */
export interface BrowseData {
  lang: string
  styles: StyleCard[]
  tree: Category[]
  facets: FacetDefs
  /** each item's options (a style's own `from-style:<id>` colour is implied, not listed) */
  options: Record<Item, OptionEntry[]>
  /** "From the style", the label of every style's own colour option */
  ownColour: string
}

/** `<hash>/picker/search-<lang>.json`, packed: [id, terms joined by '|'] per style. */
export type SearchFile = [string, string][]

/** One document per style, indexed by the app. */
export interface SearchDoc {
  id: string
  terms: string[]
}

export const AXES: Axis[] = [
  'luminance',
  'nature',
  'fidelity',
  'intensity',
  'maturity',
  'boldness',
  'sweetness',
  'era',
]
