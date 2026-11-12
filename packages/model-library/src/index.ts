// SPDX-License-Identifier: Apache-2.0
/**
 * The CC0 model library (docs/spec/scene3d.md, Model library): the catalogue, loaded on
 * use, search, and the URLs of the models and their thumbnails. No DOM, no dependency.
 */
import { searchCatalogueForAgent, type AgentModelHit } from './agent'
import type { ModelCatalogue } from './catalogue'
import type { ModelQuery } from './search'

export * from './catalogue'
export { searchCatalogueForAgent, type AgentModelHit } from './agent'
export { modelFilesBase, modelUrl, thumbUrl } from './files'
export { normalize, search, type ModelQuery } from './search'

let pending: Promise<ModelCatalogue> | null = null

/** The catalogue, imported once on first use (its own chunk in a build). */
export function loadCatalogue(): Promise<ModelCatalogue> {
  pending ??= import('../catalogue.json').then(
    (module) => (module.default ?? module) as unknown as ModelCatalogue,
  )
  pending.catch(() => (pending = null))
  return pending
}

/**
 * `scene_library_search` for agents: the best `limit` models (at most 100) for a text or a
 * query with filters, each its id, English name, category, size in metres and triangles.
 */
export async function searchForAgent(
  query: string | ModelQuery,
  limit = 20,
): Promise<AgentModelHit[]> {
  return searchCatalogueForAgent(await loadCatalogue(), query, limit)
}
