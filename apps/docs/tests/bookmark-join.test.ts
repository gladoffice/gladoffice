// SPDX-License-Identifier: Apache-2.0
// Two paragraphs that become one keep the bookmarks and comment ends of both
// (docs-source-roundtrip.md, Section breaks stay).
import { parseDocx } from '@gladoffice/docx-engine'
import type { Editor } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { after, editAndSave, run, saved } from './helpers/checked-save'

const mark = (id: number, name: string) =>
  `<w:bookmarkStart w:id="${id}" w:name="${name}"/><w:bookmarkEnd w:id="${id}"/>`
const p = (text: string, marks = '') => `<w:p>${marks}${run(text)}</w:p>`
const body = p('One', mark(1, 'First')) + p('Two', mark(2, 'Second')) + p('Three')

const press = (editor: Editor, key: string) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  return !!editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, event))
}
const names = (editor: Editor) =>
  editor.state.doc.children.map(({ textContent, attrs }) => [textContent, attrs.bookmarks])
const savedNames = async (act: (editor: Editor) => void) => {
  const { bytes } = saved(await editAndSave(body, act))
  return (await parseDocx(bytes)).blocks.slice(0, 2).map(({ bookmarks }) => bookmarks ?? [])
}

describe('two paragraphs joined', () => {
  it('keep the bookmarks of both, by Backspace, Delete or a deleted selection', async () => {
    const both = [['First', 'Second'], []]
    expect(
      await savedNames((editor) => {
        editor.commands.setTextSelection(after(editor, 'Two', 0))
        expect(press(editor, 'Backspace')).toBe(true)
      }),
    ).toEqual(both)
    expect(
      await savedNames((editor) => {
        editor.commands.setTextSelection(after(editor, 'One'))
        expect(press(editor, 'Delete')).toBe(true)
      }),
    ).toEqual(both)
    expect(
      await savedNames((editor) => {
        const [from, to] = [after(editor, 'One', 1), after(editor, 'Two', 1)]
        editor.commands.setTextSelection({ from, to })
        editor.commands.deleteSelection()
      }),
    ).toEqual(both)
  })

  it('have them once, and apart again after Undo', async () => {
    await editAndSave(body, (editor) => {
      const opened = names(editor)
      editor.commands.setTextSelection(after(editor, 'Two', 0))
      press(editor, 'Backspace')
      expect(names(editor)[0]).toEqual(['OneTwo', ['First', 'Second']])
      editor.commands.undo()
      expect(names(editor)).toEqual(opened)
    })
  })

  it('leave a bookmark with the part of its text that a drag takes elsewhere', async () => {
    await editAndSave(body, (editor) => {
      const { tr, doc } = editor.state
      const [from, to] = [after(editor, 'One', 1), after(editor, 'Two', 1)]
      tr.delete(from, to)
      const end = tr.doc.content.size - 1
      editor.view.dispatch(tr.replace(end, end, doc.slice(from, to)))
      const all = names(editor).flatMap(([, held]) => held ?? [])
      expect(all.filter((name) => name === 'Second')).toHaveLength(1)
    })
  })

  it('lose those of a paragraph deleted whole', async () => {
    expect(
      await savedNames((editor) => {
        const [from, to] = [after(editor, 'One'), after(editor, 'Two')]
        editor.commands.setTextSelection({ from, to })
        editor.commands.deleteSelection()
      }),
    ).toEqual([['First'], []])
  })

  it('stand once while Track Changes is on', async () => {
    await editAndSave(body, (editor) => {
      editor.storage.trackChanges.enabled = true
      editor.commands.setTextSelection(after(editor, 'Two', 0))
      press(editor, 'Backspace')
      expect(names(editor).flatMap(([, held]) => held ?? [])).toEqual(['First', 'Second'])
    })
  })
})
