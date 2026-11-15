// SPDX-License-Identifier: Apache-2.0
/**
 * The music library over the shell (docs/spec/music-library.md, Shell): open from Home's
 * Music card, the music editor's File menu or the address `#/music-library`. Its view is a
 * chunk of its own (`@gladoffice/music-library/view`), loaded on first open.
 */
import type { OfficeFile } from '@gladoffice/platform'
import { MUSIC_LIBRARY_ROUTE, musicLibraryParams } from '../file-kind'
import { t } from '../i18n/runtime.svelte'
import { notify } from './notices.svelte'

/** `params`: the view's address parameters (docs/spec/music-library.md, Links) */
export const musicLibrary = $state({ open: false, params: '' })

const onLibrary = () => musicLibraryParams(location.hash) !== undefined

/** the address the library was opened over, and whether opening it added a history entry */
let returnTo = '#/home'
let ownEntry = false

/** `query`: Home's music search, the words the view opens with (shell.md, Home › Music) */
export function openMusicLibrary({ query }: { query?: string } = {}): void {
  if (musicLibrary.open) return
  musicLibrary.open = true
  const words = query?.trim()
  musicLibrary.params =
    query === undefined
      ? (musicLibraryParams(location.hash) ?? '')
      : words
        ? new URLSearchParams({ q: words }).toString()
        : ''
  if (onLibrary()) return
  returnTo = location.hash || '#/home'
  history.pushState(
    null,
    '',
    musicLibrary.params ? `${MUSIC_LIBRARY_ROUTE}?${musicLibrary.params}` : MUSIC_LIBRARY_ROUTE,
  )
  ownEntry = true
}

/** The view closed itself: back to the address it was opened over. */
export function musicLibraryClosed(): void {
  musicLibrary.open = false
  if (!onLibrary()) return
  if (ownEntry) history.back()
  else history.replaceState(null, '', returnTo)
  ownEntry = false
}

/** The view changed: its parameters replace the address's, so Back still closes it. */
export function musicLibraryViewChanged(params: string): void {
  if (!musicLibrary.open || !onLibrary()) return
  musicLibrary.params = params
  history.replaceState(
    history.state,
    '',
    params ? `${MUSIC_LIBRARY_ROUTE}?${params}` : MUSIC_LIBRARY_ROUTE,
  )
}

/**
 * Back, Forward or an edited address (the raw `location.hash`): true when it names the
 * library (which then shows over whatever is in front, whose address `under` is, with the
 * address's view); any other address closes it.
 */
export function followMusicLibraryRoute(hash: string, under = '#/home'): boolean {
  const params = musicLibraryParams(hash)
  if (params !== undefined) {
    musicLibrary.params = params
    if (!musicLibrary.open) {
      returnTo = under
      ownEntry = false
    }
    musicLibrary.open = true
    return true
  }
  musicLibrary.open = false
  ownEntry = false
  return false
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
 * Open: a copy of the piece in a new music tab, named after it and saved nowhere yet. The
 * library's history entry gives way to the tab's, so Back from the tab returns to where
 * the library was opened.
 */
export async function openLibraryPiece(piece: { name: string; text: string }): Promise<void> {
  // the workspace's parts, not its barrel: a namespace of the whole workspace would be one
  // more object in the shell's first load (docs/spec/quality.md, Budgets)
  const [{ activate }, { createTab }] = await Promise.all([
    import('./workspace/state.svelte'),
    import('./workspace/tabs'),
  ])
  musicLibrary.open = false
  if (onLibrary()) history.replaceState(null, '', returnTo)
  ownEntry = false
  const tab = createTab('music', libraryPieceFile(piece.name, piece.text), undefined, false)
  // as a template: the first save asks where
  tab.saveAsFirst = true
  activate(tab.id)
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
    const piece = (await files.catalog()).pieces.find((entry) => entry.id === id)
    if (!piece) throw new Error(id)
    await openLibraryPiece({ name: piece.name, text: await files.piece(id) })
  } catch {
    notify(() => t('musicPieceNotFound'), true)
  }
}
