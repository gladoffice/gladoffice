// SPDX-License-Identifier: Apache-2.0
/**
 * The music library over the shell (docs/spec/music-library.md, Shell): open from Home's
 * Music card, the music editor's File menu or the address `#/music-library`. Its view is a
 * chunk of its own (`@gladoffice/music-library/view`), loaded on first open.
 */
import type { OfficeFile } from '@gladoffice/platform'
import { MUSIC_LIBRARY_ROUTE, readHashRoute } from '../file-kind'

export const musicLibrary = $state({ open: false })

/** the address the library was opened over, and whether opening it added a history entry */
let returnTo = '#/home'
let ownEntry = false

export function openMusicLibrary(): void {
  if (musicLibrary.open) return
  musicLibrary.open = true
  if (readHashRoute(location.hash) === 'music-library') return
  returnTo = location.hash || '#/home'
  history.pushState(null, '', MUSIC_LIBRARY_ROUTE)
  ownEntry = true
}

/** The view closed itself: back to the address it was opened over. */
export function musicLibraryClosed(): void {
  musicLibrary.open = false
  if (readHashRoute(location.hash) !== 'music-library') return
  if (ownEntry) history.back()
  else history.replaceState(null, '', returnTo)
  ownEntry = false
}

/**
 * Back, Forward or an edited address: true when it names the library (which then shows
 * over whatever is in front, whose address `under` is); any other address closes it.
 */
export function followMusicLibraryRoute(route: string, under = '#/home'): boolean {
  if (route === 'music-library') {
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
  const { activate, createTab } = await import('./workspace.svelte')
  musicLibrary.open = false
  if (readHashRoute(location.hash) === 'music-library') history.replaceState(null, '', returnTo)
  ownEntry = false
  const tab = createTab('music', libraryPieceFile(piece.name, piece.text), undefined, false)
  // as a template: the first save asks where
  tab.saveAsFirst = true
  activate(tab.id)
}
