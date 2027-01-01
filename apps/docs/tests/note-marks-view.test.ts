// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-word-fidelity.md, 5: which notes a page carries in the Markup views
import { expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import type { RevisionDisplayMode } from '@gladoffice/docs-core/editor/revision-view'
import { applyBlockMeta, type BlockBox } from '@gladoffice/docs-core/pagination'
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
  // the same list again for the same text, so that what hangs on it is not built anew
  const block = editor.view.dom.firstElementChild as HTMLElement
  expect(notes.footnoteIdsOf(undefined, block)).toBe(notes.footnoteIdsOf(undefined, block))
  editor.destroy()
})

it('a note goes with the deleted or inserted row its mark stands in', () => {
  const row = (id: string, attrs = {}) => ({
    type: 'docTableRow',
    attrs,
    content: [
      {
        type: 'docTableCell',
        content: [
          {
            type: 'docParagraph',
            content: [
              { type: 'docNoteRef', attrs: { kind: 'footnote', id, num: Number(id) } },
              { type: 'docNoteRef', attrs: { kind: 'endnote', id, num: Number(id) } },
            ],
          },
        ],
      },
    ],
  })
  const change = (kind: string) => ({ rowRevision: { kind, author: 'A' } })
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        { type: 'docTable', content: [row('1'), row('2', change('del')), row('3', change('ins'))] },
      ],
    },
  })
  let view: RevisionDisplayMode = 'all'
  const sections = { textSections: () => [], sectionEnds: () => new Set<Node | null>() }
  const notes = createNoteMarks(
    editor,
    () => new Map(),
    sections,
    () => view,
  )
  const shown = (mode: RevisionDisplayMode) => {
    view = mode
    const ids = notes.footnoteIdsOf(undefined, editor.view.nodeDOM(0) as HTMLElement)
    expect([...notes.marked().keys()]).toEqual(
      ids.flatMap((id) => [`footnote:${id}`, `endnote:${id}`]),
    )
    return ids.join()
  }
  expect(shown('all')).toBe('1,2,3')
  expect(shown('none')).toBe('1,3')
  expect(shown('original')).toBe('1,2')
  editor.destroy()
})

it('a mark the view hides takes no note band from the marks after it', () => {
  const el = document.createElement('p')
  el.getBoundingClientRect = () => ({ top: 100, height: 80 }) as DOMRect
  for (const top of [110, 0]) {
    const sup = document.createElement('sup')
    sup.setAttribute('data-note-kind', 'footnote')
    const rect = { top, height: top && 8 } as DOMRect
    sup.getBoundingClientRect = () => rect
    sup.getClientRects = () => (top ? [rect] : []) as unknown as DOMRectList
    el.appendChild(sup)
  }
  const blocks: BlockBox[] = [{ top: 0, height: 80, docxIndex: 0, el }]
  applyBlockMeta(blocks, () => ({ footnoteExtraPx: 10, footnoteBands: [{ heightPx: 10 }] }))
  expect(blocks[0]!.noteBands).toEqual([{ offset: 14, height: 10 }])
})
