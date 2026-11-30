// SPDX-License-Identifier: Apache-2.0
/**
 * The sample scenes (docs/spec/scene3d.md, New from template): `scenes.json`, loaded on use
 * with its names and tags in a language, on the model library's machinery (its files'
 * folder, its translations). No DOM.
 */
import { normalize, rankEntries, type QueryPositions } from './search'
import { loadTranslations, localiseScenes } from './translations'

/** Categories in display order. */
export const SCENE_CATEGORIES = [
  'product',
  'interior',
  'outdoor',
  'characters',
  'vehicles',
  'education',
  'abstract',
] as const
export type SceneCategory = (typeof SCENE_CATEGORIES)[number]

/** a model a sample embeds and did not make itself: a library model or one at a URL, CC0 */
export type SceneSource =
  { model: string; licence: 'CC0-1.0' } | { url: string; licence: 'CC0-1.0' }

export interface SceneEntry {
  /** `scene-<name in kebab case>`; never changes */
  id: string
  /** English in `scenes.json`; in the interface language once localised */
  name: string
  /** English, lower case, in `scenes.json`; in the interface language once localised */
  tags: string[]
  /** a localised entry's English name and tags, which search matches too */
  en?: { name: string; tags: string[] }
  category: SceneCategory
  /** the model and effort that made it */
  author: string
  licence: 'CC0-1.0'
  /** `scenes/<id>.glb`, relative to the library's files */
  file: string
  bytes: number
  triangles: number
  /** it has scene keys or a playing clip */
  animated: boolean
  sources: SceneSource[]
  /** `scene-thumbs/<id>.webp`, 480 × 270, relative to the library's files */
  thumb: string
  /** an animated scene's moment the thumbnail shows, in seconds; the saved pose without it */
  thumbTime?: number
}

export interface SceneList {
  version: 1
  categories: SceneCategory[]
  scenes: SceneEntry[]
}

let english: Promise<SceneList> | null = null

/**
 * The sample scenes, imported once on first use (their own chunk in a build), with names
 * and tags in `lang` (English by default).
 */
export function loadScenes(lang = 'en'): Promise<SceneList> {
  english ??= import('../scenes.json').then(
    (module) => (module.default ?? module) as unknown as SceneList,
  )
  english.catch(() => (english = null))
  if (lang === 'en') return english
  return Promise.all([english, loadTranslations(lang)]).then(([list, t]) => localiseScenes(list, t))
}

/**
 * The scenes whose names and tags (a localised entry's English ones too) have every word of
 * `query` at the start of a word (a script without spaces: anywhere), in the list's order;
 * then those the query's lexicon `positions` find (docs/spec/libraries.md, 9).
 */
export function searchScenes(
  scenes: readonly SceneEntry[],
  query: string,
  positions?: QueryPositions,
): SceneEntry[] {
  const fieldsOf = (entry: SceneEntry) => [
    normalize(
      [entry.name, ...entry.tags, entry.en?.name ?? '', ...(entry.en?.tags ?? [])].join(' '),
    ),
  ]
  return rankEntries(scenes, query, fieldsOf, positions)
}
