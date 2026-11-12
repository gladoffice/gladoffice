// SPDX-License-Identifier: Apache-2.0
/**
 * The model library for AI and outside agents (docs/spec/scene3d.md, AI and outside agents:
 * `scene_library_search`): the same search as the browser, answered as short plain records (the shape of
 * `ModelLibraryHit` in `@gladoffice/scene3d-core/agent`).
 * No DOM.
 */
import type { ModelCatalogue, ModelCategory } from './catalogue'
import { search, type ModelQuery } from './search'

/** a library model as an agent sees it */
export interface AgentModelHit {
  id: string
  name: string
  category: ModelCategory
  /** bounding box `[x, y, z]` in metres, Y up */
  size: [number, number, number]
  triangles: number
}

/** The best `limit` models for `query` (a text, or a query with filters), best first. */
export function searchCatalogueForAgent(
  catalogue: ModelCatalogue,
  query: string | ModelQuery,
  limit = 20,
): AgentModelHit[] {
  const options = typeof query === 'string' ? { query } : query
  const count = Math.max(0, Math.min(100, Math.floor(limit)))
  return search(catalogue, options)
    .slice(0, count)
    .map(({ id, name, category, size, triangles }) => ({
      id,
      name,
      category,
      size: [...size],
      triangles,
    }))
}
