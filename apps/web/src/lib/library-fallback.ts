// SPDX-License-Identifier: Apache-2.0
/**
 * A library item that could not go where it was sent opens as a new file instead, never
 * dropped (docs/spec/libraries.md, 3 and 5): the target stopped receiving while the item
 * loaded, or its editor refused it when it arrived (Docs in Read Mode, a PDF that may not
 * change, a picture that cannot be decoded). Loaded with a library or on a refusal.
 */
import type { LibraryInsertItem, OfficeFile } from '@gladoffice/platform'
import { t } from '../i18n/runtime.svelte'
import { notify } from './notices.svelte'
import { createTab } from './workspace/tabs'

/** A new tab, unsaved, whose first save asks where (as a library item's New file). */
function newDocument(kind: 'image' | 'svg' | 'audio', file: OfficeFile): void {
  const tab = createTab(kind, { ...file, id: crypto.randomUUID() })
  tab.saveAsFirst = true
}

/** Open an item already loaded as a new file; false for one it does not open (a template). */
export function openLibraryItem(item: LibraryInsertItem): boolean {
  if (item.library === 'pictures') newDocument('image', item.file)
  else if (item.library === 'svg-assets') newDocument('svg', item.file)
  else if (item.library === 'sounds')
    void import('@gladoffice/audio/sound-file').then(async ({ soundFile }) =>
      newDocument(
        'audio',
        await soundFile(item.sound as Parameters<typeof soundFile>[0], item.name),
      ),
    )
  else return false
  return true
}

/** An editor refused the item when it arrived: said so, and it opens as a new file. */
export function libraryItemRefused(item: LibraryInsertItem): void {
  notify(() => t('libraryInsertUnavailable'))
  openLibraryItem(item)
}
