// SPDX-License-Identifier: Apache-2.0
// The libraries' addresses (docs/spec/libraries.md, 1 and 3): the picture, SVG asset and sound
// libraries' `#/image-lib`, `#/svg-lib` and `#/sound-lib` with their view (`category`, `q`, the
// image library's `type` and the picture and SVG libraries' `color`) and what choosing does
// (`new`, or `insert` and `into`; the former `from` is read as `new`); the template gallery and
// the music library keep their own parameters and take the same origin after them. Pure, no DOM.
import type { LibraryInto } from '@gladoffice/platform'
import { FEATURE_SVG } from '@gladoffice/platform/features'
import type { Framework } from '@gladoffice/platform/github-place'
import { PICTURE_TYPES } from '@gladoffice/platform/picture-mediums.mjs'
import { isColourName } from '@gladoffice/platform/picture-colours.mjs'

/** the libraries that show in the shell's library dialog (LibraryDialog.svelte) */
export type OverlayLibrary = 'pictures' | 'svg-assets' | 'sounds'
export const OVERLAY_LIBRARIES: readonly OverlayLibrary[] = ['pictures', 'svg-assets', 'sounds']

/**
 * Each library's route (libraries.md, 1, Names and addresses, owner decision 2026-12-04): the
 * code keeps its library ids, the address names the library; the former routes are none.
 */
const LIBRARY_ROUTES: Readonly<Record<OverlayLibrary, string>> = {
  pictures: 'image-lib',
  'svg-assets': 'svg-lib',
  sounds: 'sound-lib',
}
const ROUTE_LIBRARY = Object.fromEntries(
  Object.entries(LIBRARY_ROUTES).map(([library, route]) => [route, library]),
) as Record<string, OverlayLibrary>

/** the libraries with a Color filter (gallery-frame.md, Color) */
const hasColourFilter = (library: OverlayLibrary) => library !== 'sounds'

/**
 * What choosing an item does (3): New file (no origin, or `new`, the tab it was opened from,
 * reused when empty), or Insert into the `insert` tab (5).
 */
export interface LibraryOrigin {
  new?: string
  insert?: string
  /** with `insert`: the place in the tab the item is for */
  into?: LibraryInto
  /** the template gallery: a website template opens with articles, as this project (site-content.md, 1) */
  project?: Framework
}

/** the project an address names */
export const projectIn = (params: URLSearchParams): { project?: Framework } => {
  const project = params.get('project')
  return project === 'astro' || project === 'hugo' ? { project } : {}
}

/** the library each place takes its items from */
const INTO: Record<LibraryInto, OverlayLibrary> = { background: 'pictures', effect: 'sounds' }

/** the libraries the Pictures | SVG switch joins (libraries.md, 3, The library switch) */
export const SWITCH_LIBRARIES: readonly OverlayLibrary[] = ['pictures', 'svg-assets']

/**
 * The other library of the switch, as `view` is (3): the search words, the colour and the mode
 * stay; the category and the type are the library's own and go, and so does `into`. An
 * insert target that cannot take the other library's items (`takes`) becomes New file from that tab.
 */
export function switchedView(
  view: LibraryView,
  to: OverlayLibrary,
  takes: (tabId: string, library: OverlayLibrary) => boolean,
): LibraryView {
  const query = {
    ...(view.query ? { query: view.query } : {}),
    ...(view.color && hasColourFilter(to) ? { color: view.color } : {}),
  }
  const insert = view.insert
  if (insert) {
    if (takes(insert, to)) return { library: to, ...query, insert }
    return { library: to, ...query, new: insert }
  }
  return { library: to, ...query, ...(view.new ? { new: view.new } : {}) }
}

/**
 * the tab kinds that insert each library's items: its own editor's, the design editors' and,
 * for pictures and SVG assets, Docs' and the PDF editor's (Insert › Picture, Insert image)
 */
const INSERTS: Record<OverlayLibrary, readonly string[]> = {
  pictures: ['image', 'design', 'slides', 'docs', 'pdf'],
  'svg-assets': ['svg', 'design', 'slides', 'docs', 'pdf'],
  sounds: ['audio', 'design', 'slides'],
}

/** Whether a tab of `kind` inserts `library`'s items (the mode dropdown's tabs, 3). */
export const canInsertLibrary = (library: OverlayLibrary, kind: string): boolean =>
  INSERTS[library].includes(kind)

/**
 * The view with the mode dropdown's choice (3): `target` a tab to insert into, undefined for
 * New file. `opener` is the origin the library was opened with: New file names its tab (to
 * reuse when empty), and only its tab keeps `into`.
 */
export function withMode(
  view: LibraryView,
  target: string | undefined,
  opener: LibraryOrigin,
): LibraryView {
  const { new: _new, insert: _insert, into: _into, ...rest } = view
  if (target)
    return {
      ...rest,
      insert: target,
      // only from its own library (a switch may have left it)
      ...(target === opener.insert && opener.into && view.library === INTO[opener.into]
        ? { into: opener.into }
        : {}),
    }
  const tab = opener.new ?? opener.insert
  return tab ? { ...rest, new: tab } : rest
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
  /** the picture and SVG asset libraries' Color filter (`COLOUR_NAMES`); none is Any color */
  color?: string
}

/** an image library type the address may carry */
const isType = (id: string | null | undefined): id is string =>
  !!id && (PICTURE_TYPES as readonly string[]).includes(id)

/** a stable id: a subject group, an asset category, a sound category */
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
/** search words longer than this are not an address's */
const MAX_QUERY = 200

const OVERLAY_ADDRESS = new RegExp(
  `^#\\/?(${Object.values(LIBRARY_ROUTES).join('|')})\\/?(?:\\?(.*))?$`,
)

/** The library's bare address: its default view, opened from Home. */
export const libraryRoute = (library: OverlayLibrary): string => `#/${LIBRARY_ROUTES[library]}`

/** the origin's parameters; `from` is the former name of `new` */
const ORIGIN_PARAMS = ['new', 'from', 'insert', 'into', 'project']

/**
 * `new` (or the former `from`), `insert` and `into` read from an address's parameters; a tab
 * `isOpen` does not know is dropped, and `into` only goes with `insert`.
 */
function readOrigin(
  params: URLSearchParams,
  isOpen: TabCheck,
  library?: OverlayLibrary,
): LibraryOrigin {
  const insert = params.get('insert')
  const into = params.get('into') as LibraryInto | null
  // an insert target must take this library's items now (3); else New file
  if (insert && isOpen(insert, library))
    return { insert, ...(library && into && INTO[into] === library ? { into } : {}) }
  const tab = params.get('new') ?? params.get('from')
  return tab && isOpen(tab) ? { new: tab } : library ? {} : projectIn(params)
}

/**
 * Whether a tab is open; with `insertOf`, whether it takes that library's items now (its kind,
 * its editor up, not read-only: libraries.md, 3)
 */
type TabCheck = (tabId: string, insertOf?: OverlayLibrary) => boolean

/** Add an origin's parameters, in their order (`new`, or `insert` then `into`). */
function addOrigin(params: URLSearchParams, origin: LibraryOrigin): void {
  if (origin.insert) {
    params.append('insert', origin.insert)
    if (origin.into) params.append('into', origin.into)
  } else if (origin.new) params.append('new', origin.new)
  else if (origin.project) params.append('project', origin.project)
}

/**
 * The view a raw (undecoded) hash names, or undefined for another address. Unknown
 * parameters and malformed values are left out; so is the SVG asset library with SVG off.
 */
export function parseLibraryAddress(
  hash: string,
  isOpen: TabCheck = () => false,
  withSvg = FEATURE_SVG,
): LibraryView | undefined {
  const match = OVERLAY_ADDRESS.exec(hash)
  if (!match) return undefined
  const library = ROUTE_LIBRARY[match[1]!]!
  if (library === 'svg-assets' && !withSvg) return undefined
  const params = new URLSearchParams(match[2] ?? '')
  const category = params.get('category')
  const query = params.get('q')?.trim()
  // only the image library has a Type filter; an unknown type is dropped
  const type = library === 'pictures' ? params.get('type') : null
  // the picture and SVG asset libraries have a Color filter; an unknown colour is dropped
  const color = hasColourFilter(library) ? params.get('color') : null
  return {
    library,
    ...(category && ID.test(category) ? { category } : {}),
    ...(query && query.length <= MAX_QUERY ? { query } : {}),
    ...(isType(type) ? { type } : {}),
    ...(isColourName(color) ? { color } : {}),
    ...readOrigin(params, isOpen, library),
  }
}

/** A view's address: defaults left out, then the origin (`#/image-lib` is All, no search). */
export function libraryAddress(view: LibraryView): string {
  const params = new URLSearchParams()
  if (view.category) params.append('category', view.category)
  const query = view.query?.trim()
  if (query) params.append('q', query)
  if (view.library === 'pictures' && isType(view.type)) params.append('type', view.type)
  if (hasColourFilter(view.library) && isColourName(view.color)) params.append('color', view.color)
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
  if (!ORIGIN_PARAMS.some((name) => search.has(name))) return { params, origin }
  for (const name of ORIGIN_PARAMS) search.delete(name)
  return { params: search.toString(), origin }
}
