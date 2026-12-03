// SPDX-License-Identifier: Apache-2.0
/**
 * The CC0 model library (docs/spec/scene3d.md, Model library): the catalogue, loaded on
 * use with its names and tags in a language, search, and the URLs of the models and their
 * thumbnails. No DOM, no dependency.
 */
import { searchCatalogueForAgent, type AgentModelHit } from './agent'
import type { ModelCatalogue } from './catalogue'
import type { ModelQuery } from './search'
import { loadTranslations, localise } from './translations'

export * from './catalogue'
export { searchCatalogueForAgent, type AgentModelHit } from './agent'
export { modelFilesBase, modelUrl, thumbUrl } from './files'
export { normalize, search, type ModelQuery } from './search'
export {
  loadScenes,
  searchScenes,
  SCENE_CATEGORIES,
  type SceneCategory,
  type SceneEntry,
  type SceneList,
  type SceneSource,
} from './scenes'
export { loadTranslations, localise, localiseScenes, type ModelTranslations } from './translations'

let english: Promise<ModelCatalogue> | null = null
const localised = new Map<string, Promise<ModelCatalogue>>()

function loadEnglish(): Promise<ModelCatalogue> {
  english ??= import('../catalogue.json').then(
    (module) => (module.default ?? module) as unknown as ModelCatalogue,
  )
  english.catch(() => (english = null))
  return english
}

/**
 * The catalogue, imported once on first use (its own chunk in a build), with its names and
 * tags in `lang` (an interface language code; English by default): that language's
 * translations are a chunk of their own, fetched once when first asked for.
 */
export function loadCatalogue(lang = 'en'): Promise<ModelCatalogue> {
  if (lang === 'en') return loadEnglish()
  let pending = localised.get(lang)
  if (!pending) {
    pending = Promise.all([loadEnglish(), loadTranslations(lang)]).then(([catalogue, t]) =>
      localise(catalogue, t),
    )
    localised.set(lang, pending)
    pending.catch(() => localised.delete(lang))
  }
  return pending
}

/**
 * `scene_library_search` for agents: the best `limit` models (at most 100) for a text or a
 * query with filters, each its id, name (in the query's `lang`, else `lang`, else English),
 * category, size in metres and triangles.
 */
export async function searchForAgent(
  query: string | ModelQuery,
  limit = 20,
  lang = 'en',
): Promise<AgentModelHit[]> {
  const options = typeof query === 'string' ? { query } : query
  const own = options.lang ?? lang
  return searchCatalogueForAgent(await loadCatalogue(own), { ...options, lang: own }, limit)
}
