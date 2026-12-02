// SPDX-License-Identifier: Apache-2.0
// The libraries' addresses (docs/spec/libraries.md, 1): the picture, SVG asset and sound
// libraries' `#/pictures`, `#/svg-assets` and `#/sounds` with their view (`category`, `q`, and
// the image library's `type`) and
// where they were opened (`from`, `insert`, `into`); the template gallery and the music
// library keep their own parameters and take the same origin after them. Pure, no DOM.
import { FEATURE_SVG } from '@gladoffice/platform/features'
import { PICTURE_TYPES } from '@gladoffice/artboard/picture-mediums.mjs'

/** the libraries that show in the shell's library dialog (LibraryDialog.svelte) */
export type OverlayLibrary = 'pictures' | 'svg-assets' | 'sounds'
export const OVERLAY_LIBRARIES: readonly OverlayLibrary[] = ['pictures', 'svg-assets', 'sounds']

/** Where a library was opened: plainly from a tab, or to insert into one (5). */
export interface LibraryOrigin {
  from?: string
  insert?: string
  /** with `insert`: the picture is for the page's background */
  into?: 'background'
}

/** A view of the picture, SVG asset or sound library, and where it was opened. */
export interface LibraryView extends LibraryOrigin {
  library: OverlayLibrary
  /** the rail's choice, a stable id; none is All */
  category?: string
  /** the search words; none is no search */
  query?: string
  /** the image library's Type filter (packages/templates/IMAGES.md §12, Type filter); none is Any */
  type?: string
}

/** an image library type the address may carry */
const isType = (id: string | null | undefined): id is string =>
  !!id && (PICTURE_TYPES as readonly string[]).includes(id)

/** a stable id: a subject group, an asset category, a sound category */
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
/** search words longer than this are not an address's */
const MAX_QUERY = 200

const OVERLAY_ADDRESS = /^#\/?(pictures|svg-assets|sounds)\/?(?:\?(.*))?$/

/** The library's bare address: its default view, opened from Home. */
export const libraryRoute = (library: OverlayLibrary): string => `#/${library}`

/**
 * `from`, `insert` and `into` read from an address's parameters; a tab `isOpen` does not know
 * is dropped, and `into` only goes with `insert`.
 */
function readOrigin(params: URLSearchParams, isOpen: (tabId: string) => boolean): LibraryOrigin {
  const insert = params.get('insert')
  if (insert && isOpen(insert))
    return { insert, ...(params.get('into') === 'background' ? { into: 'background' } : {}) }
  const from = params.get('from')
  return from && isOpen(from) ? { from } : {}
}

/** Add an origin's parameters, in their order (`from`, or `insert` then `into`). */
function addOrigin(params: URLSearchParams, origin: LibraryOrigin): void {
  if (origin.insert) {
    params.append('insert', origin.insert)
    if (origin.into) params.append('into', origin.into)
  } else if (origin.from) params.append('from', origin.from)
}

/**
 * The view a raw (undecoded) hash names, or undefined for another address. Unknown
 * parameters and malformed values are left out; so is the SVG asset library with SVG off.
 */
export function parseLibraryAddress(
  hash: string,
  isOpen: (tabId: string) => boolean = () => false,
  withSvg = FEATURE_SVG,
): LibraryView | undefined {
  const match = OVERLAY_ADDRESS.exec(hash)
  if (!match) return undefined
  const library = match[1] as OverlayLibrary
  if (library === 'svg-assets' && !withSvg) return undefined
  const params = new URLSearchParams(match[2] ?? '')
  const category = params.get('category')
  const query = params.get('q')?.trim()
  // only the image library has a Type filter; an unknown type is dropped
  const type = library === 'pictures' ? params.get('type') : null
  return {
    library,
    ...(category && ID.test(category) ? { category } : {}),
    ...(query && query.length <= MAX_QUERY ? { query } : {}),
    ...(isType(type) ? { type } : {}),
    ...readOrigin(params, isOpen),
  }
}

/** A view's address: defaults left out, then the origin (`#/pictures` is All, no search). */
export function libraryAddress(view: LibraryView): string {
  const params = new URLSearchParams()
  if (view.category) params.append('category', view.category)
  const query = view.query?.trim()
  if (query) params.append('q', query)
  if (view.library === 'pictures' && isType(view.type)) params.append('type', view.type)
  addOrigin(params, view)
  const search = params.toString()
  return search ? `${libraryRoute(view.library)}?${search}` : libraryRoute(view.library)
}

/**
 * Another library's address (the template gallery's, the music library's) with an origin
 * after its own parameters; any origin it had is replaced.
 */
export function withOrigin(address: string, origin: LibraryOrigin): string {
  const at = address.indexOf('?')
  const base = at < 0 ? address : address.slice(0, at)
  const { params } = splitOrigin(at < 0 ? '' : address.slice(at + 1))
  const search = new URLSearchParams(params)
  addOrigin(search, origin)
  const query = search.toString()
  return query ? `${base}?${query}` : base
}

/**
 * Another library's parameters (without `?`) split into its own and the origin they carry;
 * the origin's tab must be open (`isOpen`), else it is dropped.
 */
export function splitOrigin(
  params: string,
  isOpen: (tabId: string) => boolean = () => true,
): { params: string; origin: LibraryOrigin } {
  const search = new URLSearchParams(params)
  const origin = readOrigin(search, isOpen)
  if (!['from', 'insert', 'into'].some((name) => search.has(name))) return { params, origin }
  for (const name of ['from', 'insert', 'into']) search.delete(name)
  return { params: search.toString(), origin }
}
