// SPDX-License-Identifier: Apache-2.0
// Two paragraphs that become one keep the bookmarks and comment ends of both
// (docs-source-roundtrip.md, Section breaks stay).
import { parseDocx } from '@gladoffice/docx-engine'
import { pmDocToSavePlan } from '@gladoffice/docs-core/editor/convert'
import type { Editor } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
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

  it('keep each bookmark exactly once in any order of joins, splits, Undo and Redo', async () => {
    const words = ['One', 'Two', 'Six', 'Four']
    const marks = words.map((word, i) => p(word, mark(i + 1, `${word}Mark`))).join('')
    const { blocks } = await parseDocx(await buildDocx({ bodyXml: marks }))
    const names = words.map((word) => `${word}Mark`).sort()
    let seed = 7
    const random = (below: number) => (seed = (seed * 48271) % 2147483647) % below
    await editAndSave(marks, (editor) => {
      const done: string[] = []
      for (let step = 0; step < 400; step++) {
        const { doc } = editor.state
        const at = random(doc.childCount)
        const start = doc.children.slice(0, at).reduce((sum, { nodeSize }) => sum + nodeSize, 1)
        const kind = random(6)
        if (kind < 2 && at > 0) {
          editor.commands.setTextSelection(start)
          press(editor, 'Backspace')
        } else if (kind < 4 && doc.childCount < 8) {
          editor.commands.setTextSelection(start + random(doc.child(at).content.size + 1))
          press(editor, 'Enter')
        } else if (kind === 4) editor.commands.undo()
        else if (kind === 5) editor.commands.redo()
        done.push(editor.state.doc.children.map(({ textContent }) => textContent).join('|'))
        const { saveBlocks } = pmDocToSavePlan(editor.getJSON() as never, blocks)
        const held = saveBlocks.flatMap((block) =>
          block.kind === 'generated'
            ? (block.block.bookmarks ?? [])
            : block.kind === 'original'
              ? (blocks.find(({ docxIndex }) => docxIndex === block.docxIndex)?.bookmarks ?? [])
              : [],
        )
        expect(held.sort(), done.slice(-6).join(' > ')).toEqual(names)
      }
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
