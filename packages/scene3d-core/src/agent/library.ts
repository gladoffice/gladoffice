// SPDX-License-Identifier: Apache-2.0
/**
 * The model library for the agent (docs/spec/scene3d.md, AI and outside agents): a model of
 * `packages/model-library` is added as `{ kind: 'model', library: '<catalogue id>' }`, and
 * `model3d_library_search` finds one. The core never reaches the library itself: the
 * caller passes a `ModelLibrary` (the editor a fetch from our own host, the command line the
 * fetched library files); without one, both answer that the library is not installed.
 */

/** a search result, compact for a model */
export interface ModelLibraryHit {
  id: string
  name: string
  category: string
  /** bounding box in metres, Y up */
  size: [number, number, number]
  triangles: number
}

export interface ModelLibrary {
  /** the best matches of a query, at most `limit` */
  search(query: string, options?: { category?: string; limit?: number }): Promise<ModelLibraryHit[]>
  /** a library model's GLB; throws for an unknown id */
  bytes(id: string, signal?: AbortSignal): Promise<Uint8Array>
}

export const LIBRARY_NOT_INSTALLED = 'the model library is not installed'

/** results a search returns when no limit is asked */
export const LIBRARY_SEARCH_LIMIT = 20

/** `model3d_library_search`'s input schema (the in-app tool and the MCP tool share it) */
export const LIBRARY_SEARCH_SCHEMA = {
  type: 'object',
  properties: {
    query: { type: 'string', description: 'words of the name or tags, such as "office chair"' },
    category: {
      type: 'string',
      description:
        'furniture, office, electronics, kitchen, food, buildings, street, nature, vehicles, space, people, animals, props or shapes',
    },
    limit: { type: 'integer', description: `results at most (default ${LIBRARY_SEARCH_LIMIT})` },
  },
  required: ['query'],
} as const

/** the search answer: `{ results }` for an add of `{ kind: 'model', library: id }`, or an error */
export async function librarySearch(
  library: ModelLibrary | undefined,
  input: Record<string, unknown>,
): Promise<{ output: string; isError?: true }> {
  if (!library) return { output: LIBRARY_NOT_INSTALLED, isError: true }
  const query = typeof input.query === 'string' ? input.query.trim() : ''
  if (!query) return { output: 'query is required', isError: true }
  const limit =
    typeof input.limit === 'number' && input.limit >= 1
      ? Math.min(Math.floor(input.limit), 100)
      : LIBRARY_SEARCH_LIMIT
  const category = typeof input.category === 'string' ? input.category : undefined
  try {
    const results = await library.search(query, { limit, ...(category ? { category } : {}) })
    return {
      output: JSON.stringify({
        results,
        ...(results.length
          ? { note: 'add one with {"op":"add","node":{"kind":"model","library":"<id>"}}' }
          : { note: 'nothing found: try fewer or other words, or no category' }),
      }),
    }
  } catch (error) {
    return { output: error instanceof Error ? error.message : String(error), isError: true }
  }
}
