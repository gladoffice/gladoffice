// SPDX-License-Identifier: Apache-2.0
/**
 * `picture_search` of the image library, one definition for every editor agent that inserts
 * library pictures (docs/spec/agent-editors.md, Library pictures; Library pictures and SVG
 * assets in Docs and PDF): the Image tab's, Docs' and the PDF editor's. Pictures are never
 * generated; the library's files come from GladOffice's own picture site. Loaded with an
 * agent, never in an editor's first open.
 */
import type { AgentToolCapability } from '@gladoffice/platform'
import { TYPES } from '../library/source'

/** the Type filter's ids (packages/templates/IMAGES.md §12), as the library browser lists them */
const TYPE_IDS = TYPES.map(([id]) => id)
/** the kinds a search may widen to */
const KINDS = ['picture', 'texture', 'pattern', 'graphic', 'decoration', 'logo'] as const

const library = () => import('@gladoffice/templates/picture-library').then((m) => m.pictureLibrary)

/** `then` names the op or tool that puts a hit in (Image's insertPicture, Docs' insert_picture…) */
export function pictureSearchTool(then: string): AgentToolCapability {
  return {
    tool: {
      name: 'picture_search',
      description: `Find pictures in the GladOffice image library by words in any language. Pictures are never generated: query words match subjects and styles; kinds widen the search to textures, patterns, graphics, decorations or logos. Each hit: name, subject, styles, aspect. Then ${then}.`,
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          kinds: { type: 'array', items: { type: 'string', enum: [...KINDS] } },
          type: { type: 'string', enum: TYPE_IDS },
          limit: { type: 'integer', minimum: 1, maximum: 20, description: 'default 8' },
        },
        required: ['query'],
      },
    },
    effect: 'read',
  }
}

/** The hits of a `picture_search` input, or the error the model sees. */
export async function searchLibraryPictures(
  input: Record<string, unknown>,
): Promise<{ pictures: unknown[] } | { error: string }> {
  const query = typeof input.query === 'string' ? input.query.trim() : ''
  if (!query) return { error: 'give a query' }
  const n = Number.isInteger(input.limit) ? Math.min(20, Math.max(1, input.limit as number)) : 8
  const kinds = Array.isArray(input.kinds) ? (input.kinds as never[]) : undefined
  const type = input.type === undefined ? undefined : String(input.type)
  if (type !== undefined && !TYPE_IDS.includes(type as never))
    return { error: `type is one of ${TYPE_IDS.join(', ')}` }
  const pictures = await (
    await library()
  ).search!(query, { n, ...(kinds?.length ? { kinds } : {}), ...(type ? { type } : {}) })
  return { pictures }
}

/**
 * The library picture `name` (a name from picture_search): its address and its title, or null
 * when the library has no picture of that name.
 */
export async function libraryPicture(name: string): Promise<{ url: string; title: string } | null> {
  const lib = await library()
  const [found] = await lib.search!(name, { n: 1, kinds: [...KINDS] })
  if (!found || found.name !== name) return null
  return { url: lib.url(name), title: name.replace(/\.[^.]+$/, '') }
}

/** The bytes of library picture `name` with its type, or why not (`error`, for the model). */
export async function libraryPictureFile(
  name: unknown,
  fetcher: typeof fetch = fetch,
): Promise<{ bytes: Uint8Array; mimeType: string; title: string } | { error: string }> {
  const found = typeof name === 'string' && name ? await libraryPicture(name) : null
  if (!found)
    return { error: `no library picture "${String(name)}": use a name from picture_search` }
  try {
    const response = await fetcher(found.url)
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const blob = await response.blob()
    return {
      bytes: new Uint8Array(await blob.arrayBuffer()),
      mimeType: blob.type || 'image/webp',
      title: found.title,
    }
  } catch (error) {
    return { error: `the picture could not be loaded: ${(error as Error).message}` }
  }
}
