// SPDX-License-Identifier: Apache-2.0
/**
 * The libraries over the shell (docs/spec/libraries.md, 1 and 2): `openLibrary` opens any of
 * the five; the picture, SVG asset and sound libraries show in one dialog
 * (LibraryDialog.svelte, loaded on first open) over whatever is in front, at their own
 * address, as the music library does (music-library.svelte.ts).
 */
import type { LibraryId, LibraryInsertItem } from '@gladoffice/platform'
import {
  categoryGalleryRoute,
  galleryRoute,
  readHashRoute,
  templateRoute,
  tileKind,
} from '../file-kind'
import {
  libraryAddress,
  parseLibraryAddress,
  withOrigin,
  type LibraryOrigin,
  type LibraryView,
  type OverlayLibrary,
} from '../libraries'
import { hashOverlay } from './hash-overlay'
import { openMusicLibrary } from './music-library.svelte'
import { ui } from './ui.svelte'
import { activate, findTab } from './workspace.svelte'

/** the picture, SVG asset or sound library's view while it shows */
export const libraries = $state<{ view: LibraryView | undefined }>({ view: undefined })

const parse = (hash: string) => parseLibraryAddress(hash, (id) => !!findTab(id))
const onLibrary = () => parseLibraryAddress(location.hash) !== undefined
const address = hashOverlay((hash) => parseLibraryAddress(hash) !== undefined)

/** editors that wait for an insert-mode item as a promise (`pickSvgAsset`), by tab */
const waits = new Map<string, (item: LibraryInsertItem | null) => void>()

/** Hand an insert-mode item to the tab's waiting promise: false when none waits. */
export function deliverInsert(tabId: string, item: LibraryInsertItem | null): boolean {
  const wait = waits.get(tabId)
  waits.delete(tabId)
  wait?.(item)
  return !!wait
}

/**
 * Open a library (docs/spec/libraries.md, 2): from Home with no origin, from an editor with
 * `from` its tab, or to insert into a tab (`insert`, and `into` for a page's background).
 */
export function openLibrary(library: LibraryId, origin: LibraryOrigin = {}): void {
  const tabId = origin.from ?? origin.insert
  if (library === 'music') return openMusicLibrary(tabId ? { from: tabId } : {})
  if (library === 'templates') return openTemplates(origin)
  const view: LibraryView = { library, ...origin }
  const previous = libraries.view
  if (previous?.insert && previous.insert !== view.insert) deliverInsert(previous.insert, null)
  libraries.view = view
  if (previous && onLibrary()) history.replaceState(history.state, '', libraryAddress(view))
  else address.pushed(libraryAddress(view))
}

/**
 * The template gallery on the tab's editor's entry: over Home, its address after the tab's,
 * so closing it returns to the tab (shell.md, Home › Templates). File › New from template…
 * opens it from the tab (`from`), the Templates panel's Open template library to use a
 * template there (`insert`, libraries.md, 5).
 */
function openTemplates({ from, insert }: LibraryOrigin): void {
  const tabId = from ?? insert
  const tab = tabId ? findTab(tabId) : undefined
  const route = (tab && categoryGalleryRoute(tileKind(tab.kind, tab.docKind))) ?? galleryRoute()
  const origin: LibraryOrigin = !tab ? {} : insert ? { insert: tab.id } : { from: tab.id }
  activate('home', false)
  ui.templateLink = templateRoute(readHashRoute(withOrigin(route, origin)))
}

/**
 * A library to insert into a tab, as a promise (the SVG Vector editor's Assets button,
 * `pickSvgAsset`): the chosen item, or null when the library closes without one. A second
 * call ends the first one's wait with null.
 */
export function awaitLibraryInsert(
  library: OverlayLibrary,
  tabId: string,
): Promise<LibraryInsertItem | null> {
  deliverInsert(tabId, null)
  return new Promise((resolve) => {
    waits.set(tabId, resolve)
    openLibrary(library, { insert: tabId })
  })
}

function end(): LibraryView | undefined {
  const view = libraries.view
  libraries.view = undefined
  if (view?.insert) deliverInsert(view.insert, null)
  return view
}

/** The dialog closed itself (Close, Escape): back to the address it was opened over. */
export function libraryClosed(): void {
  if (!libraries.view) return
  end()
  address.closed()
}

/**
 * A chosen item closes the library. Inserted into a tab: back to that tab. Opened as a
 * document: the library's history entry gives way to the tab's.
 */
export function libraryChosen(insertedInto?: string): void {
  end()
  if (!insertedInto) return address.replaced()
  address.closed()
  // opened by its address over another view: the tab's address in its place
  if (!onLibrary() && location.hash !== `#/${insertedInto}`)
    history.replaceState(null, '', `#/${insertedInto}`)
}

/**
 * The view's category, search or medium changed: it replaces the address, so Back still
 * closes it.
 */
export function libraryViewChanged({
  category,
  query,
  medium,
}: {
  category?: string
  query?: string
  medium?: string
}): void {
  const view = libraries.view
  if (!view || !onLibrary()) return
  const next: LibraryView = { ...view, category, query, medium }
  if (!category) delete next.category
  if (!query) delete next.query
  if (!medium) delete next.medium
  libraries.view = next
  history.replaceState(history.state, '', libraryAddress(next))
}

/**
 * Back, Forward or an edited address (the raw `location.hash`): true when it names a library
 * (which then shows over whatever is in front, whose address `under` is); any other address
 * closes it. An origin whose tab is not open and unknown parameters leave the address.
 */
export function followLibraryRoute(hash: string, under = '#/home'): boolean {
  const view = parse(hash)
  if (!view) {
    if (libraries.view) end()
    address.left()
    return false
  }
  const previous = libraries.view
  if (previous?.insert && previous.insert !== view.insert) deliverInsert(previous.insert, null)
  libraries.view = view
  if (!previous) address.followed(under)
  const normal = libraryAddress(view)
  if (normal !== hash) history.replaceState(history.state, '', normal)
  return true
}
