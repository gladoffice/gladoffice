// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import { NOBODYS } from '@gladoffice/docs-core/editor/streaming-tail-guard'
import { COMPARED, documentEdits } from '@gladoffice/platform/document-edits'

/** The changes of a bare editor, counted as the mounted one's are. */
export function editorEdits(editor: Editor) {
  const edits = documentEdits({ onDirty() {} })
  editor.on('update', ({ transaction }) => {
    const nobodys = transaction.getMeta(NOBODYS)
    if (nobodys) edits.nobody(nobodys)
    else edits.changed(COMPARED)
  })
  return edits
}
