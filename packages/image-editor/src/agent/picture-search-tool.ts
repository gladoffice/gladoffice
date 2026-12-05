// SPDX-License-Identifier: Apache-2.0
/**
 * `picture_search` of the image library, one definition for every editor agent that inserts
 * library pictures (docs/spec/agent-editors.md, Library pictures; Library pictures and SVG
 * assets in Docs and PDF): the Image tab's, Docs' and the PDF editor's. Pictures are never
 * generated; the library's files come from GladOffice's own picture site. Loaded with an
 * agent, never in an editor's first open; the definition alone
 * (`@gladoffice/platform/library-search-tools`) may be in one.
 */
import {
  PICTURE_SEARCH_KINDS as KINDS,
  pictureSearchTool,
} from '@gladoffice/platform/library-search-tools'
import { PICTURE_TYPES } from '@gladoffice/platform/picture-mediums.mjs'

export { pictureSearchTool }

/** the Type filter's ids (packages/templates/IMAGES.md §12), as the library browser lists them */
const TYPE_IDS: readonly string[] = PICTURE_TYPES

const library = () => import('@gladoffice/templates/picture-library').then((m) => m.pictureLibrary)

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
