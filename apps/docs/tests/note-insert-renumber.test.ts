// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { nextNoteId, parseDocx, type NoteInfo } from '@gladoffice/docx-engine'
import { blocksToPmDoc } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { PHASED_APPEND } from '@gladoffice/docs-core/editor/streaming-tail-guard'
import { PHASED_MIN_BLOCKS, setContentPhased } from '@gladoffice/docs-core/phased-content'
import { appendStreamedNodes } from '../src/renderer/file-load'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { notesPart } from './helpers/notes'
import { deleteNote, submitNote, type ReviewContext } from '../src/renderer/review-actions'

/** the in-text reference marks of one kind, in document order */
function marks(editor: Editor, kind: 'footnote' | 'endnote'): Array<{ id: string; num: number }> {
  const out: Array<{ id: string; num: number }> = []
  editor.state.doc.descendants((node) => {
    if (node.type.name !== 'docNoteRef' || node.attrs.kind !== kind) return true
    out.push({ id: String(node.attrs.id), num: Number(node.attrs.num) })
    return false
  })
  return out
}

function makeEditor(): Editor {
  return new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          attrs: { docxIndex: 0 },
          content: [
            { type: 'text', text: 'alpha' },
            { type: 'docNoteRef', attrs: { kind: 'footnote', id: '3', num: 1 } },
          ],
        },
        {
          type: 'docParagraph',
          attrs: { docxIndex: 1 },
          content: [
            { type: 'text', text: 'beta' },
            { type: 'docNoteRef', attrs: { kind: 'footnote', id: '5', num: 2 } },
          ],
        },
      ],
    },
  })
}

function makeCtx(editor: Editor, footnotes: NoteInfo[]): { ctx: ReviewContext; state: NoteInfo[] } {
  const state = [...footnotes]
  const ctx = {
    editor,
    notePrompt: { kind: 'footnote' },
    setFootnotes: (value: unknown) => {
      const next =
        typeof value === 'function'
          ? (value as (prev: NoteInfo[]) => NoteInfo[])(state)
          : (value as NoteInfo[])
      state.splice(0, state.length, ...next)
    },
    setNotesDirty: () => undefined,
    footnotes,
  } as unknown as ReviewContext
  return { ctx, state }
}

describe('inserting a note above the existing ones', () => {
  it('renumbers the marks already in the body into document order', () => {
    const editor = makeEditor()
    // the caret sits before both existing marks, so the new one comes first
    editor.commands.setTextSelection(1)
    const { ctx, state } = makeCtx(editor, [
      { id: '3', text: 'first note' },
      { id: '5', text: 'second note' },
    ])

    submitNote(ctx, 'inserted note')

    const newId = nextNoteId([
      { id: '3', text: '' },
      { id: '5', text: '' },
    ])
    // document order is the new mark, then the two that were already there
    expect(marks(editor, 'footnote')).toEqual([
      { id: newId, num: 1 },
      { id: '3', num: 2 },
      { id: '5', num: 3 },
    ])
    // the note list itself still appends
    expect(state.map((n) => n.id)).toEqual(['3', '5', newId])
    editor.destroy()
  })

  it('leaves the marks of the other kind alone', () => {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: {
        type: 'doc',
        content: [
          {
            type: 'docParagraph',
            attrs: { docxIndex: 0 },
            content: [
              { type: 'text', text: 'alpha' },
              { type: 'docNoteRef', attrs: { kind: 'endnote', id: '9', num: 1 } },
              { type: 'docNoteRef', attrs: { kind: 'footnote', id: '3', num: 1 } },
            ],
          },
        ],
      },
    })
    editor.commands.setTextSelection(1)
    const { ctx } = makeCtx(editor, [{ id: '3', text: 'a footnote' }])

    submitNote(ctx, 'inserted note')

    expect(marks(editor, 'endnote')).toEqual([{ id: '9', num: 1 }])
    expect(marks(editor, 'footnote').map((m) => m.num)).toEqual([1, 2])
    editor.destroy()
  })
})

const ref = (id: number) => `<w:r><w:footnoteReference w:id="${id}"/></w:r>`
const para = (text: string, rest = '', pPr = '') =>
  `<w:p>${pPr}<w:r><w:t>${text}</w:t></w:r>${rest}</w:p>`
const RESTART = '<w:footnotePr><w:numRestart w:val="eachSect"/></w:footnotePr>'
const BREAK = `<w:pPr><w:sectPr>${RESTART}<w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:pPr>`

async function openBody(bodyXml: string, sectPrExtra = ''): Promise<Editor> {
  const file = await parseDocx(
    await buildDocx({
      bodyXml,
      sectPrExtra,
      ...notesPart('footnote', [1, 2, 3, 4, 5]),
    }),
  )
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
  })
  editor.storage.noteNumbers.file = file
  const content = blocksToPmDoc(file.blocks) as never
  editor.chain().setMeta('addToHistory', false).setContent(content).run()
  return editor
}
const nums = (editor: Editor) => marks(editor, 'footnote').map(({ id, num }) => [id, num])
const markPos = (editor: Editor, id: string) => {
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'docNoteRef' && node.attrs.id === id) at = pos
  })
  return at
}
const takeOut = (editor: Editor, id: string) => {
  const at = markPos(editor, id)
  editor.view.dispatch(editor.state.tr.delete(at, at + 1))
}

describe('the numbers after a mark comes or goes', () => {
  it('a mark deleted by hand moves the later ones up, and one Undo puts all back', async () => {
    const editor = await openBody(para('a', ref(1)) + para('b', ref(2)) + para('c', ref(3)))
    takeOut(editor, '2')
    expect(nums(editor)).toEqual([
      ['1', 1],
      ['3', 2],
    ])
    editor.commands.undo()
    expect(nums(editor)).toEqual([
      ['1', 1],
      ['2', 2],
      ['3', 3],
    ])
    editor.destroy()
  })

  it('a new note keeps the start number and the restart of each section', async () => {
    const editor = await openBody(
      para('a', ref(1)) + para('b', ref(2), BREAK) + para('c', ref(3)) + para('d', ref(4)),
      '<w:footnotePr><w:numStart w:val="5"/><w:numRestart w:val="eachSect"/></w:footnotePr>',
    )
    expect(nums(editor).map(([, num]) => num)).toEqual([1, 2, 5, 6])
    const { ctx } = makeCtx(
      editor,
      [1, 2, 3, 4, 5].map((id) => ({ id: String(id), text: '' })),
    )
    editor.commands.setTextSelection(1)
    submitNote(ctx, 'first')
    expect(nums(editor).map(([, num]) => num)).toEqual([1, 2, 3, 5, 6])
    takeOut(editor, '3')
    expect(nums(editor).map(([, num]) => num)).toEqual([1, 2, 3, 5])
    editor.destroy()
  })

  it('a note marked in a block that is drawn as read is counted', async () => {
    const nested = `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${para('in', ref(2))}</w:tc></w:tr></w:tbl>`
    const outer = `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr>${nested}<w:p/></w:tc></w:tr></w:tbl>`
    const editor = await openBody(para('a', ref(1)) + outer + para('b', ref(3)) + para('c', ref(4)))
    expect(nums(editor)).toEqual([
      ['1', 1],
      ['3', 3],
      ['4', 4],
    ])
    takeOut(editor, '3')
    expect(nums(editor)).toEqual([
      ['1', 1],
      ['4', 3],
    ])
    editor.destroy()
  })

  it('a note marked in the caption of a kept picture or chart is counted', async () => {
    const field = '<w:fldSimple w:instr=" SEQ Figure "><w:r><w:t>1</w:t></w:r></w:fldSimple>'
    const picture =
      '<w:r><w:drawing><wp:inline><wp:extent cx="9525" cy="9525"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="rIdImg1"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>'
    const caption = `<w:p>${picture}<w:r><w:t>Figure </w:t></w:r>${field}${ref(2)}</w:p>`
    const editor = await openBody(
      para('a', ref(1)) + caption + para('b', ref(3)) + para('c', ref(4)),
    )
    expect(editor.state.doc.child(1).type.name).toBe('docProtected')
    takeOut(editor, '4')
    expect(nums(editor)).toEqual([
      ['1', 1],
      ['3', 3],
    ])
    takeOut(editor, '1')
    expect(nums(editor)).toEqual([['3', 2]])
    // the caption goes, and its note with it
    editor.commands.setNodeSelection(editor.state.doc.child(0).nodeSize)
    editor.commands.deleteSelection()
    expect(nums(editor)).toEqual([['3', 1]])
    editor.destroy()
  })

  it('a section break that goes without a mark takes its restart along', async () => {
    const editor = await openBody(
      para('a', ref(1)) + para('end', '', BREAK) + para('c', ref(3)),
      RESTART,
    )
    expect(nums(editor).map(([, num]) => num)).toEqual([1, 1])
    const from = editor.state.doc.child(0).nodeSize
    editor.view.dispatch(editor.state.tr.delete(from, from + editor.state.doc.child(1).nodeSize))
    expect(nums(editor).map(([, num]) => num)).toEqual([1, 2])
    editor.commands.undo()
    expect(nums(editor).map(([, num]) => num)).toEqual([1, 1])
    editor.destroy()
  })

  it('what loads after a mark was put in follows it, also after Undo', async () => {
    const editor = await openBody(para('a', ref(1)) + para('b'))
    const late = editor.schema.nodes.docNoteRef!.create({ kind: 'footnote', id: '2', num: 2 })
    editor.view.dispatch(
      editor.state.tr.insert(
        1,
        editor.schema.nodes.docNoteRef!.create({ kind: 'footnote', id: '9', num: 1 }),
      ),
    )
    const para2 = editor.schema.nodes.docParagraph!.create(null, late)
    const { tr } = editor.state
    editor.view.dispatch(
      tr
        .insert(tr.doc.content.size, para2)
        .setMeta('addToHistory', false)
        .setMeta(PHASED_APPEND, true),
    )
    expect(nums(editor)).toEqual([
      ['9', 1],
      ['1', 2],
      ['2', 3],
    ])
    editor.commands.undo()
    expect(nums(editor)).toEqual([
      ['1', 1],
      ['2', 2],
    ])
    editor.commands.redo()
    expect(nums(editor).map(([, num]) => num)).toEqual([1, 2, 3])
    editor.destroy()
  })

  it('a mark put in while a long file loads counts in its very last block too', async () => {
    const last = PHASED_MIN_BLOCKS + 99
    const body = Array.from({ length: last + 1 }, (_, i) =>
      para(`p${i}`, i === 0 ? ref(1) : i === last ? ref(2) : ''),
    )
    const file = await parseDocx(
      await buildDocx({ bodyXml: body.join(''), ...notesPart('footnote', [1, 2]) }),
    )
    const editor = await openBody(para('a'))
    editor.storage.noteNumbers.file = file
    const chunks: (() => void)[] = []
    setContentPhased(
      {
        owner: editor.view,
        setContent: (doc) =>
          void editor
            .chain()
            .setMeta(PHASED_APPEND, true)
            .setContent(doc as never)
            .run(),
        appendNodes: (nodes) => appendStreamedNodes(editor, nodes),
        isDestroyed: () => false,
        resetHistory: () => {},
        setLoading: () => {},
        getDirty: () => true,
        setDirty: () => {},
      },
      blocksToPmDoc(file.blocks) as never,
      (chunk) => chunks.push(chunk),
    )
    const added = editor.schema.nodes.docNoteRef!.create({ kind: 'footnote', id: '9', num: 1 })
    editor.view.dispatch(editor.state.tr.insert(1, added))
    expect(chunks.length).toBeGreaterThan(0)
    while (chunks.length) chunks.shift()!()
    expect(nums(editor)).toEqual([
      ['9', 1],
      ['1', 2],
      ['2', 3],
    ])
    editor.destroy()
  })

  it('typing leaves the numbers as read', async () => {
    const editor = await openBody(para('a', ref(1)) + para('b', ref(2)))
    editor.commands.insertContentAt(1, 'x')
    const before = editor.state
    editor.view.dispatch(editor.state.tr.insertText('y', 1))
    expect(before.doc.childCount).toBe(editor.state.doc.childCount)
    expect(nums(editor)).toEqual([
      ['1', 1],
      ['2', 2],
    ])
    editor.destroy()
  })
})

describe('deleting a note whose list order differs from document order', () => {
  it('renumbers the surviving marks by document order, not by list index', () => {
    // the marks read 3, 5, 7 down the body, but the list was created 7, 3, 5
    // (the caret moved between insertions), so the two orders disagree
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: {
        type: 'doc',
        content: [
          {
            type: 'docParagraph',
            attrs: { docxIndex: 0 },
            content: [
              { type: 'text', text: 'alpha' },
              { type: 'docNoteRef', attrs: { kind: 'footnote', id: '3', num: 1 } },
            ],
          },
          {
            type: 'docParagraph',
            attrs: { docxIndex: 1 },
            content: [
              { type: 'text', text: 'beta' },
              { type: 'docNoteRef', attrs: { kind: 'footnote', id: '5', num: 2 } },
            ],
          },
          {
            type: 'docParagraph',
            attrs: { docxIndex: 2 },
            content: [
              { type: 'text', text: 'gamma' },
              { type: 'docNoteRef', attrs: { kind: 'footnote', id: '7', num: 3 } },
            ],
          },
        ],
      },
    })
    const { ctx, state } = makeCtx(editor, [
      { id: '7', text: 'third note' },
      { id: '3', text: 'first note' },
      { id: '5', text: 'second note' },
    ])

    deleteNote(ctx, 'footnote', '5')

    // '3' still comes before '7' in the body, so it keeps number 1; numbering
    // off the surviving list (7, 3) would hand it 2 and read 1, 2 descending
    expect(marks(editor, 'footnote')).toEqual([
      { id: '3', num: 1 },
      { id: '7', num: 2 },
    ])
    // the list drops the note, and its own order is left alone
    expect(state.map((n) => n.id)).toEqual(['7', '3'])
    editor.destroy()
  })
})

describe('editing a note (its Edit button opens the prompt on its id)', () => {
  it('replaces only the text of that note and leaves the marks alone', () => {
    const editor = makeEditor()
    const { ctx, state } = makeCtx(editor, [
      { id: '3', text: 'first note' },
      { id: '5', text: 'second note' },
    ])
    ;(ctx as { notePrompt: unknown }).notePrompt = { kind: 'footnote', id: '5' }
    const before = editor.state.doc.toJSON()

    submitNote(ctx, 'second note, edited')

    expect(state).toEqual([
      { id: '3', text: 'first note' },
      { id: '5', text: 'second note, edited' },
    ])
    expect(editor.state.doc.toJSON()).toEqual(before)
    expect(marks(editor, 'footnote')).toEqual([
      { id: '3', num: 1 },
      { id: '5', num: 2 },
    ])
  })
})
