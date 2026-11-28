// SPDX-License-Identifier: Apache-2.0
import { Editor } from '@tiptap/core'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { expect, it } from 'vitest'
import { editorExtensions } from '../src/editor/extensions'
import { key } from '../src/editor/pagination-gaps/gap-plugins'

it('layout decorations follow edits until the next layout replaces them', () => {
  const editor = new Editor({ extensions: editorExtensions, content: '<p>body</p>' })
  const { view } = editor
  try {
    expect(key.getState(view.state)).toBe(DecorationSet.empty)
    const layout = DecorationSet.create(view.state.doc, [
      Decoration.inline(1, 5, { class: 'layout-mark' }),
    ])
    view.dispatch(view.state.tr.setMeta(key, layout))
    view.dispatch(view.state.tr.insertText('new ', 1))
    expect(view.dom.querySelector('.layout-mark')?.textContent).toBe('body')
    expect(view.dom.textContent).toBe('new body')

    view.dispatch(view.state.tr.setMeta(key, DecorationSet.empty))
    expect(view.dom.querySelector('.layout-mark')).toBeNull()
  } finally {
    editor.destroy()
  }
})
