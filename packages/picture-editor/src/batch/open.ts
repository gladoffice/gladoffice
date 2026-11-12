// SPDX-License-Identifier: Apache-2.0
/**
 * Batch convert outside the editor (`@gladoffice/picture-editor/batch`; docs/spec/
 * conversions.md, 4): the Other viewers page opens the dialog in a modal over the page,
 * with no Picture tab. Loaded on the click that opens it.
 */
import { mount, unmount } from 'svelte'
import type { OfficeFile } from '@gladoffice/platform'
import BatchModal from './BatchModal.svelte'

export function openBatch(options: {
  /** the UI language, read live */
  lang: () => string
  /** the shell's export: it picks the destination */
  exportFile: (file: OfficeFile) => Promise<boolean>
}): void {
  const target = document.createElement('div')
  document.body.append(target)
  const app = mount(BatchModal, {
    target,
    props: {
      ...options,
      close: () => void unmount(app).then(() => target.remove()),
    },
  })
}
