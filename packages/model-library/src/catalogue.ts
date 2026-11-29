// SPDX-License-Identifier: Apache-2.0
/**
 * The model library's catalogue (docs/spec/scene3d.md, Model library): every model with
 * its source, licence, measures and file paths, and the packs they come from. Written by
 * `tools/model-library/import.mjs`; read here without a DOM.
 */

/** Categories in display order. */
export const MODEL_CATEGORIES = [
  'furniture',
  'office',
  'electronics',
  'kitchen',
  'food',
  'buildings',
  'street',
  'nature',
  'vehicles',
  'space',
  'people',
  'animals',
  'props',
  'shapes',
] as const
export type ModelCategory = (typeof MODEL_CATEGORIES)[number]

export const MODEL_SOURCES = ['gladoffice', 'kenney', 'polyhaven'] as const
export type ModelSource = (typeof MODEL_SOURCES)[number]

export interface ModelEntry {
  /** `<source>-<pack short name>-<name in kebab case>`; never changes */
  id: string
  /** English in `catalogue.json`; in the interface language once localised (`localise`) */
  name: string
  /** English, lower case, in `catalogue.json`; in the interface language once localised */
  tags: string[]
  /** a localised entry's English name and tags, which search matches too */
  en?: { name: string; tags: string[] }
  category: ModelCategory
  source: ModelSource
  /** a pack id of `packs` (and of SOURCES.md) */
  pack: string
  /** the file or asset name at the source */
  sourceId: string
  sourceUrl: string
  author: string
  licence: 'CC0-1.0'
  /** `models/<id>.glb`, relative to the library's files */
  file: string
  bytes: number
  triangles: number
  /** bounding box in metres, Y up */
  size: [number, number, number]
  /** `thumbs/<id>.webp`, 256 px, relative to the library's files */
  thumb: string
}

export interface ModelPack {
  id: string
  name: string
  source: ModelSource
  url: string
  licence: 'CC0-1.0'
  /** `licences/<pack>.txt` in this package */
  licenceFile: string
  /** YYYY-MM-DD */
  downloaded: string
}

export interface ModelCatalogue {
  version: 1
  categories: ModelCategory[]
  packs: ModelPack[]
  models: ModelEntry[]
}
