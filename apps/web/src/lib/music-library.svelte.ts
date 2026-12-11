// SPDX-License-Identifier: Apache-2.0
/**
 * The music library over the shell (docs/spec/music-library.md, Shell): open from Home's
 * Music card, the music editor's File menu or the address `#/music-lib`. Its view is a
 * chunk of its own (`@gladoffice/music-library/view`), loaded on first open.
 */
import { mimeTypeForName, type OfficeFile } from '@gladoffice/platform'
import { MUSIC_LIBRARY_ROUTE, musicLibraryParams } from '../file-kind'
import { currentLang, t } from '../i18n/runtime.svelte'
import { splitOrigin, withOrigin } from '../libraries'
import { hashOverlay } from './hash-overlay'
import { historyReplace } from './history-queue'
import { notify } from './notices.svelte'
import { findTab } from './workspace.svelte'

/**
 * `params`: the view's address parameters (docs/spec/music-library.md, Links); `from`: the
 * music tab that opened it, whose score a piece may replace (libraries.md, 3), or ''
 */
export const musicLibrary = $state({ open: false, params: '', from: '', session: 0 })

const onLibrary = () => musicLibraryParams(location.hash) !== undefined

const address = hashOverlay((hash) => musicLibraryParams(hash) !== undefined)

/** The library's address for its view, and the tab it was opened from after it. */
const libraryAddress = () =>
  withOrigin(
    musicLibrary.params ? `${MUSIC_LIBRARY_ROUTE}?${musicLibrary.params}` : MUSIC_LIBRARY_ROUTE,
    musicLibrary.from ? { new: musicLibrary.from } : {},
  )

/**
 * `query`: Home's music search, the words the view opens with (shell.md, Home › Music);
 * `from`: the music tab that opened it (File › Music library…)
 */
export function openMusicLibrary({ query, from }: { query?: string; from?: string } = {}): void {
  if (musicLibrary.open) return
  musicLibrary.open = true
  musicLibrary.session += 1
  musicLibrary.from = from ?? ''
  const words = query?.trim()
  musicLibrary.params =
    query === undefined
      ? splitOrigin(musicLibraryParams(location.hash) ?? '').params
      : words
        ? new URLSearchParams({ q: words }).toString()
        : ''
  address.pushed(libraryAddress())
}

/** The view closed itself: back to the address it was opened over. */
export function musicLibraryClosed(): void {
  musicLibrary.open = false
  // the user left it: a piece still downloading is void (its ticket, libraries.md, 3)
  musicLibrary.session += 1
  void address.closed()
}

/** The view changed: its parameters replace the address's, so Back still closes it. */
export function musicLibraryViewChanged(params: string): void {
  if (!musicLibrary.open || !onLibrary()) return
  musicLibrary.params = params
  historyReplace(libraryAddress())
}

/**
 * Back, Forward or an edited address (the raw `location.hash`): true when it names the
 * library (which then shows over whatever is in front, whose address `under` is, with the
 * address's view); any other address closes it.
 */
export function followMusicLibraryRoute(hash: string, under = '#/home'): boolean {
  const params = musicLibraryParams(hash)
  if (params !== undefined) {
    // a tab that is not open (a reload, a shared link) is dropped (libraries.md, 1)
    const own = splitOrigin(params, (id) => !!findTab(id))
    musicLibrary.params = own.params
    musicLibrary.from = own.origin.new ?? ''
    // the former `from=` is rewritten to `new=`, and a dropped tab leaves, at once (libraries.md, 1)
    const raw = new URLSearchParams(params)
    if (raw.has('from') || (raw.has('new') && !musicLibrary.from)) historyReplace(libraryAddress())
    if (!musicLibrary.open) {
      address.followed(under)
      musicLibrary.session += 1
    }
    musicLibrary.open = true
    return true
  }
  musicLibraryLeft(hash)
  return false
}

/**
 * Back or another address left the music library (Settings and Install too, which the shell
 * follows first): a piece still loading is void (its ticket; libraries.md, 3).
 */
export function musicLibraryLeft(hash: string): void {
  if (musicLibraryParams(hash) !== undefined) return
  if (musicLibrary.open) musicLibrary.session += 1
  musicLibrary.open = false
  address.left()
}

/** A library piece as a new file: its own id, so every Open is a separate copy. */
export function libraryPieceFile(name: string, text: string): OfficeFile {
  return {
    id: crypto.randomUUID(),
    name: `${name}.gladmusic`,
    bytes: new TextEncoder().encode(text),
    mimeType: 'application/vnd.gladoffice.music+json',
    lastModified: Date.now(),
  }
}

/**
 * Download (music-library.md, Download): a piece's file saved as every export, a save picker
 * where the browser has one, else a download.
 */
export async function downloadLibraryFile({
  name,
  bytes,
}: {
  name: string
  bytes: Uint8Array
}): Promise<void> {
  const { exportFromEditor } = await import('./workspace/save')
  await exportFromEditor({
    id: crypto.randomUUID(),
    name,
    bytes,
    mimeType: mimeTypeForName(name),
    lastModified: Date.now(),
  })
}

/**
 * Open: a copy of the piece in a new music tab, named after it and saved nowhere yet. The
 * library's history entry gives way to the tab's, so Back from the tab returns to where
 * the library was opened. Opened from a music tab, the libraries' rule decides
 * (libraries.md, 3): an empty score gives way to the copy, one with content asks first.
 */
export async function openLibraryPiece(
  piece: { name: string; text: string },
  /**
   * the ticket of the library's opening the piece was chosen in (libraries.md, 3): a piece
   * that arrives after the user left that opening (Escape, Back, then maybe opened again)
   * does nothing at all; the score it may replace is the one the address names when it
   * arrives (an edited address included)
   */
  ticket?: number,
): Promise<void> {
  const valid = () => ticket === undefined || musicLibrary.session === ticket
  if (!valid()) return
  // only a choice made in the library has its origin: a piece from Home (no ticket) never
  // replaces the score an earlier opening came from (review round 4)
  const from = ticket === undefined ? '' : musicLibrary.from
  // the workspace's parts, not its barrel: a namespace of the whole workspace would be one
  // more object in the shell's first load (docs/spec/quality.md, Budgets)
  const [{ activate }, { createTab }] = await Promise.all([
    import('./workspace/state.svelte'),
    import('./workspace/tabs'),
  ])
  const make = (show = true) => {
    const tab = createTab('music', libraryPieceFile(piece.name, piece.text), undefined, false)
    // as a template: the first save asks where
    tab.seedFromFile()
    // unshown when it takes an empty score's place and history entry (libraries.md, 3)
    if (show) activate(tab.id)
    return tab
  }
  /** `onto`: the empty score the copy replaces: back onto its history entry (libraries.md, 3) */
  const close = (onto?: string) => {
    musicLibrary.open = false
    if (onto) return address.closedOn(`#/${onto}`)
    address.replaced()
  }
  // a piece from Home (no ticket) is no choice of the library: a library opened since stays,
  // and the copy opens behind it
  if (ticket === undefined) {
    make(!musicLibrary.open)
    return
  }
  if (!from) {
    if (!valid()) return
    close()
    make()
    return
  }
  const { chooseLibraryItem } = await import('./library-choose')
  await chooseLibraryItem(
    { editor: 'music', name: piece.name, load: async () => make },
    { new: from },
    close,
    undefined,
    valid,
  )
}

type LibraryFiles = import('@gladoffice/music-library/files').LibraryFiles
/** The library's files: Home makes one per visit, for its piece count and Music strip. */
export const newLibraryFiles = (): Promise<LibraryFiles> =>
  import('@gladoffice/music-library/files').then(({ LibraryFiles }) => new LibraryFiles())

/**
 * A library piece by id (Home's Music strip, `#/new/music?piece=<id>`): a copy in a new music
 * tab, as Open does; an unknown or unloadable piece leaves Home with a notice
 * (docs/spec/shell.md, New links › A library piece).
 */
export async function openMusicPiece(
  id: string,
  library: Promise<LibraryFiles> = newLibraryFiles(),
): Promise<void> {
  try {
    const files = await library
    const piece = (await files.find(id))?.piece
    if (!piece) throw new Error(id)
    await openLibraryPiece({ name: piece.name, text: await files.piece(id, currentLang()) })
  } catch {
    notify(() => t('musicPieceNotFound'), true)
  }
}
