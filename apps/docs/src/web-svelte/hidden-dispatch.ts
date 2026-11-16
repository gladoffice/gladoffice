// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import type { Transaction } from '@tiptap/pm/state'

/**
 * Dispatch a linked tab's save into the host editor, hidden behind that tab
 * (docs/spec/image-editor.md, Linked tab). Firefox gives a hidden (display:none) frame no
 * Selection while its editor keeps the focus, and ProseMirror then fails to draw the
 * selection; the hidden editor gives up the focus first.
 */
export function dispatchToHidden(editor: Editor, tr: Transaction): void {
  const { view } = editor
  if (view.hasFocus() && !(view.root as Document).getSelection()) view.dom.blur()
  view.dispatch(tr)
}
