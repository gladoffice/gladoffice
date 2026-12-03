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
  canInsertLibrary,
  libraryAddress,
  parseLibraryAddress,
  switchedView,
  withMode,
  withOrigin,
  type LibraryOrigin,
  type LibraryView,
  type OverlayLibrary,
} from '../libraries'
import { t } from '../i18n/runtime.svelte'
import { hashOverlay } from './hash-overlay'
import { historyReplace } from './history-queue'
import { openMusicLibrary } from './music-library.svelte'
import { notify } from './notices.svelte'
import { ui } from './ui.svelte'
import { activate, findTab, type Tab } from './workspace.svelte'

/**
 * the picture, SVG asset or sound library's view while it shows, the origin it was opened
 * with (the mode dropdown's New file names its tab again, 3), and its choice ticket
 * (`session`): each opening issues one, and the user leaving it (Close, Escape, Back) voids
 * it; a choice acts only while its ticket is still the current one (libraries.md, 3)
 */
export const libraries = $state<{
  view: LibraryView | undefined
  opener: LibraryOrigin
  session: number
}>({
  view: undefined,
  opener: {},
  session: 0,
})

/**
 * A tab takes `library`'s items now (3, 5): its kind inserts them, its editor is up to receive
 * them, and it is not read-only (a file edited in another window, a git Preview).
 */
export function receives(library: OverlayLibrary, tab: Tab | undefined): tab is Tab {
  return (
    !!tab &&
    canInsertLibrary(library, tab.kind) &&
    tab.mounted &&
    !tab.openElsewhere &&
    !tab.readOnly
  )
}

/** `receives` by tab id */
export const takes = (tabId: string, library: OverlayLibrary): boolean =>
  receives(library, findTab(tabId))

const parse = (hash: string) =>
  parseLibraryAddress(hash, (id, insertOf) =>
    insertOf ? receives(insertOf, findTab(id)) : !!findTab(id),
  )

/** an address or a control named an insert target that cannot take the items: New file */
const insertRefused = () => notify(() => t('libraryInsertUnavailable'))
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
 * Open a library (docs/spec/libraries.md, 2 and 3): from Home with no origin (New file), from
 * an editor for a new file with `new` its tab, or to insert into a tab (`insert`, and `into`
 * for a page's background).
 */
export function openLibrary(library: LibraryId, origin: LibraryOrigin = {}): void {
  const tabId = origin.new ?? origin.insert
  if (library === 'music') return openMusicLibrary(tabId ? { from: tabId } : {})
  if (library === 'templates') return openTemplates(origin)
  if (origin.insert && !receives(library, findTab(origin.insert))) {
    insertRefused()
    origin = {}
  }
  const view: LibraryView = { library, ...origin }
  show(view)
  libraries.opener = origin
}

/** Show a view: a waiting tab that is no longer the target stops waiting; the address follows. */
function show(view: LibraryView): void {
  const previous = libraries.view
  if (previous?.insert && previous.insert !== view.insert) deliverInsert(previous.insert, null)
  if (!previous) libraries.session += 1
  libraries.view = view
  if (previous && onLibrary()) historyReplace(libraryAddress(view))
  else address.pushed(libraryAddress(view))
}

/**
 * The mode dropdown's choice (3): `target` a tab to insert into, undefined for New file. The
 * address is replaced, so Back still closes the library in one step.
 */
export function libraryModeChanged(target: string | undefined): void {
  const view = libraries.view
  if (!view) return
  show(withMode(view, target, libraries.opener))
}

/**
 * The Pictures | SVG switch (3): the other library with the same search words and mode, its
 * address in place of this one's.
 */
export function librarySwitched(to: OverlayLibrary): void {
  const view = libraries.view
  if (!view || view.library === to) return
  show(switchedView(view, to, takes))
}

/**
 * The template gallery on the tab's editor's entry: over Home, its address after the tab's,
 * so closing it returns to the tab (shell.md, Home › Templates). File › New from template…
 * opens it for a new file from the tab (`new`), the Templates panel's Open template library
 * to use a template there (`insert`, libraries.md, 5).
 */
function openTemplates({ new: fresh, insert }: LibraryOrigin): void {
  const tabId = fresh ?? insert
  const tab = tabId ? findTab(tabId) : undefined
  const route = (tab && categoryGalleryRoute(tileKind(tab.kind, tab.docKind))) ?? galleryRoute()
  const origin: LibraryOrigin = !tab ? {} : insert ? { insert: tab.id } : { new: tab.id }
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
  // the user left it: a choice still loading is void (its ticket, 3)
  libraries.session += 1
  end()
  void address.closed()
}

/**
 * A chosen item closes the library. Inserted into a tab: back to that tab. Opened as a
 * document: the library's history entry gives way to the tab's.
 */
export function libraryChosen(onto?: string): Promise<void> | void {
  end()
  if (!onto) return address.replaced()
  // onto a tab (inserted into, or an empty tab the item replaces): Back to the opener when it
  // is that tab; that tab's address in its place otherwise (Home's count, then Insert into a
  // design: the design shows, never Home again)
  return address.closedOn(`#/${onto}`)
}

/**
 * The view's category, search or type changed: it replaces the address, so Back still
 * closes it.
 */
export function libraryViewChanged({
  category,
  query,
  type,
}: {
  category?: string
  query?: string
  type?: string
}): void {
  const view = libraries.view
  if (!view || !onLibrary()) return
  const next: LibraryView = { ...view, category, query, type }
  if (!category) delete next.category
  if (!query) delete next.query
  if (!type) delete next.type
  libraries.view = next
  historyReplace(libraryAddress(next))
}

/**
 * Back, Forward or an edited address (the raw `location.hash`): true when it names a library
 * (which then shows over whatever is in front, whose address `under` is); any other address
 * closes it. An origin whose tab is not open and unknown parameters leave the address.
 */
export function followLibraryRoute(hash: string, under = '#/home'): boolean {
  const view = parse(hash)
  if (!view) {
    if (libraries.view) {
      // Back or another address left it: a choice still loading is void
      libraries.session += 1
      end()
    }
    address.left()
    return false
  }
  // an open tab named to insert into that cannot take the items (a Sheets tab, a locked one)
  // (read as the address parser reads it: a malformed escape is no tab, never an error)
  const named = new URLSearchParams(hash.split('?')[1] ?? '').get('insert')
  if (!view.insert && named && findTab(named)) insertRefused()
  const previous = libraries.view
  if (previous?.insert && previous.insert !== view.insert) deliverInsert(previous.insert, null)
  libraries.view = view
  if (!previous) {
    libraries.session += 1
    address.followed(under)
    const { new: fresh, insert, into } = view
    libraries.opener = insert ? { insert, ...(into ? { into } : {}) } : fresh ? { new: fresh } : {}
  }
  const normal = libraryAddress(view)
  if (normal !== hash) historyReplace(normal)
  return true
}
