// SPDX-License-Identifier: Apache-2.0
/**
 * A library item that could not go where it was sent opens as a new file instead, never
 * dropped (docs/spec/libraries.md, 3 and 5): the target stopped receiving while the item
 * loaded, or its editor refused it when it arrived (Docs in Read Mode, a PDF that may not
 * change, a picture that cannot be decoded). Loaded with a library or on a refusal.
 */
import type { LibraryInsertItem, OfficeFile } from '@gladoffice/platform'
import { t } from '../i18n/runtime.svelte'
import { libraries } from './libraries.svelte'
import { notify } from './notices.svelte'
import { createTab, createTemplateTab } from './workspace/tabs'

/** whether the new tab is shown: not under a library open now (it keeps its address) */
const shown = () => !libraries.view

/** A new tab, unsaved, whose first save asks where (as a library item's New file). */
function newDocument(kind: 'image' | 'svg' | 'audio', file: OfficeFile): void {
  const tab = createTab(kind, { ...file, id: crypto.randomUUID() }, undefined, shown())
  tab.saveAsFirst = true
}

/**
 * Open an item already loaded as a new file: a picture, an SVG asset or a sound in a new tab
 * of its editor; a template as a new document made from it, in the preview's language. The
 * new tab is shown, except while a library is open over the page (one opened again since):
 * then it opens in the background and the library stays as it is.
 */
export function openLibraryItem(item: LibraryInsertItem): void {
  if (item.library === 'pictures') newDocument('image', item.file)
  else if (item.library === 'svg-assets') newDocument('svg', item.file)
  else if (item.library === 'sounds')
    void import('@gladoffice/audio/sound-file').then(async ({ soundFile }) =>
      newDocument(
        'audio',
        await soundFile(item.sound as Parameters<typeof soundFile>[0], item.name),
      ),
    )
  else
    void import('@gladoffice/templates').then(({ templateLibrary }) => {
      const meta = templateLibrary.index.find((entry) => entry.id === item.id)
      if (meta) createTemplateTab(meta, shown(), item.lang)
    })
}

/** An editor refused the item when it arrived: said so, and it opens as a new file. */
export function libraryItemRefused(item: LibraryInsertItem): void {
  notify(() => t('libraryInsertUnavailable'))
  openLibraryItem(item)
}
