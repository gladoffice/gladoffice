// SPDX-License-Identifier: Apache-2.0
/**
 * A library item that could not go where it was sent opens as a new file instead, never
 * dropped (docs/spec/libraries.md, 3 and 5): the target stopped receiving while the item
 * loaded, or its editor refused it when it arrived (Docs in Read Mode, a PDF that may not
 * change, a picture that cannot be decoded). Loaded with a library or on a refusal.
 */
import type { LibraryInsertItem, OfficeFile } from '@gladoffice/platform'
import { t } from '../i18n/runtime.svelte'
import { historyStep } from './history-queue'
import { notify } from './notices.svelte'
import { findTab } from './workspace/state.svelte'
import { createTab, createTemplateTab } from './workspace/tabs'

/**
 * whether a late item's tab is shown: only while a tab or Home is what the page shows; over
 * any library, the template gallery or a preview, Settings or a page it opens in the
 * background and leaves that address as it is
 */
const nothingOver = (): boolean => {
  const id = location.hash.replace(/^#\/?/, '')
  return id === '' || id === 'home' || !!findTab(id)
}

/**
 * Open something late (a refused library item, an editor's refused template): `open` with
 * whether its tab is shown, decided where history has settled (a library closing just now
 * has gone back; review r6) by `nothingOver`.
 */
export function openLate(open: (show: boolean) => void): void {
  void historyStep(() => open(nothingOver()))
}

/** A new tab, unsaved, whose first save asks where (as a library item's New file). */
function newDocument(kind: 'image' | 'svg' | 'audio', file: OfficeFile, show: boolean): void {
  const tab = createTab(kind, { ...file, id: crypto.randomUUID() }, undefined, show)
  tab.saveAsFirst = true
}

/**
 * Open an item already loaded as a new file: a picture, an SVG asset or a sound in a new tab
 * of its editor; a template as a new document made from it, in the preview's language. `show`
 * (the library that chose it closing now): the new tab is shown; otherwise it is shown only
 * while nothing is over the page (`nothingOver`), else it opens in the background.
 */
export function openLibraryItem(item: LibraryInsertItem, show?: boolean): void {
  // decided right before the tab is made, after anything it loads (review r7)
  const place = (make: (shown: boolean) => void) =>
    show === undefined ? openLate(make) : make(show)
  if (item.library === 'pictures') place((shown) => newDocument('image', item.file, shown))
  else if (item.library === 'svg-assets') place((shown) => newDocument('svg', item.file, shown))
  else if (item.library === 'sounds')
    void import('@gladoffice/audio/sound-file').then(async ({ soundFile }) => {
      const file = await soundFile(item.sound as Parameters<typeof soundFile>[0], item.name)
      place((shown) => newDocument('audio', file, shown))
    })
  else
    void import('@gladoffice/templates').then(({ templateLibrary }) => {
      const meta = templateLibrary.index.find((entry) => entry.id === item.id)
      if (meta) place((shown) => createTemplateTab(meta, shown, item.lang))
    })
}

/** An editor refused the item when it arrived: said so, and it opens as a new file. */
export function libraryItemRefused(item: LibraryInsertItem, show?: boolean): void {
  notify(() => t('libraryInsertUnavailable'))
  openLibraryItem(item, show)
}
