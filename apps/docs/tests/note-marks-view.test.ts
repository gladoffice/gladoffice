// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-word-fidelity.md, 5: which notes a page carries in the Markup views
import { expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import type { RevisionDisplayMode } from '@gladoffice/docs-core/editor/revision-view'
import { createNoteMarks } from '../src/renderer/note-marks'

it('a note whose mark is a tracked change goes where the view hides the change', () => {
  // tdf141660, RP050: Word shows no deleted footnote, and the number of the next one stays
  const mark = (id: string, change?: string) => ({
    type: 'docNoteRef',
    attrs: { kind: 'footnote', id, num: Number(id) },
    ...(change ? { marks: [{ type: change, attrs: { author: 'A' } }] } : {}),
  })
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          content: [{ type: 'text', text: 'a' }, mark('1'), mark('2', 'del'), mark('3', 'ins')],
        },
      ],
    },
  })
  let view: RevisionDisplayMode = 'all'
  const sections = { textSections: () => [], sectionEnds: () => new Set<Node | null>() }
  const now = () => view
  const notes = createNoteMarks(editor, () => new Map(), sections, now)
  const shown = (mode: RevisionDisplayMode) => {
    view = mode
    const block = editor.view.dom.firstElementChild as HTMLElement
    const ids = notes.footnoteIdsOf(undefined, block)
    expect([...notes.marked().keys()]).toEqual(ids.map((id) => `footnote:${id}`))
    return ids.join()
  }
  expect(shown('all')).toBe('1,2,3')
  expect(shown('simple')).toBe('1,3')
  expect(shown('none')).toBe('1,3')
  expect(shown('original')).toBe('1,2')
  editor.destroy()
})
