// SPDX-License-Identifier: Apache-2.0
// Tracked changes beyond the body's own paragraphs (docs-word-fidelity.md, 10).
import { acceptAllRevisions, rejectAllRevisions } from '@gladoffice/docs-core/editor/revisions'
import type { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { describe, expect, it } from 'vitest'
import { after, editAndSave, run, saved } from './helpers/checked-save'

const by = (author: string, id = 9) =>
  `w:id="${id}" w:author="${author}" w:date="2026-12-01T00:00:00Z"`
const ins = (author: string, id?: number) => `<w:ins ${by(author, id)}/>`
const del = (author: string, id?: number) => `<w:del ${by(author, id)}/>`
const p = (text: string, pPr = '', mark = '') =>
  `<w:p>${pPr || mark ? `<w:pPr>${pPr}${mark && `<w:rPr>${mark}</w:rPr>`}</w:pPr>` : ''}${text && run(text)}</w:p>`
const row = (cells: string, trPr = '') =>
  `<w:tr>${trPr && `<w:trPr>${trPr}</w:trPr>`}<w:tc><w:tcPr><w:tcW w:w="900" w:type="dxa"/></w:tcPr>${cells}</w:tc></w:tr>`
const table = (rows: string, tblPr = '') =>
  `<w:tbl><w:tblPr><w:tblW w:w="900" w:type="dxa"/>${tblPr}</w:tblPr><w:tblGrid><w:gridCol w:w="900"/></w:tblGrid>${rows}</w:tbl>`
const TAIL = p('Tail')
const CHANGE = /<w:(?:ins|del|moveFrom|moveTo|\w+Change)\b/

const track = (editor: Editor, author = 'Ann') =>
  Object.assign(editor.storage.trackChanges, { enabled: true, author })
/** the text of each paragraph, those of cells too */
const texts = (editor: Editor) => {
  const out: string[] = []
  editor.state.doc.descendants((node) => {
    if (node.isTextblock) out.push(`${node.attrs.align ?? ''}:${node.textContent}`)
  })
  return out
}
const open = (xml: string) => xml.slice('<w:body>'.length)
const act = async (body: string, edit: (editor: Editor) => void) =>
  saved(await editAndSave(body, edit)).xml
async function look(body: string, edit: (editor: Editor) => void = () => {}) {
  let found: string[] = []
  await act(body, (editor) => {
    edit(editor)
    found = texts(editor)
  })
  return found
}

describe('paragraphs of a table cell', () => {
  const START = table(row(p('One two', '<w:jc w:val="center"/>') + p('Three'))) + TAIL
  const was = ['center:One two', ':Three', ':Tail']

  for (const [name, edit, now] of [
    [
      'Enter',
      (editor) => {
        editor.commands.setTextSelection(after(editor, 'One'))
        editor.commands.splitBlock()
      },
      ['center:One', 'center: two', ':Three', ':Tail'],
    ],
    [
      'a deletion over two paragraphs',
      (editor) => {
        const { tr, doc } = editor.state
        const [from, to] = [after(editor, 'One'), after(editor, 'Th')]
        editor.view.dispatch(tr.setSelection(TextSelection.create(doc, from, to)).deleteSelection())
      },
      null,
    ],
    [
      'a deletion of the first paragraph',
      (editor) => {
        const { tr, doc } = editor.state
        const start = after(editor, 'One two', 0)
        const range = TextSelection.create(doc, start, after(editor, 'Three', 0))
        editor.view.dispatch(tr.setSelection(range).deleteSelection())
      },
      null,
    ],
    [
      'an alignment',
      (editor) => {
        editor.commands.setTextSelection(after(editor, 'Th'))
        editor.commands.updateAttributes('docParagraph', { align: 'right' })
      },
      ['center:One two', 'right:Three', ':Tail'],
    ],
  ] as Array<[string, (editor: Editor) => void, string[] | null]>)
    it(`${name} is recorded, saved and settled`, async () => {
      const plain = now ?? (await look(START, edit))
      const xml = await act(START, (editor) => {
        track(editor)
        edit(editor)
      })
      expect(xml).toMatch(/<w:(?:rPr><w:(?:ins|del)|pPrChange)\b/)
      expect(await look(open(xml), rejectAllRevisions)).toEqual(was)
      expect(await look(open(xml), acceptAllRevisions)).toEqual(plain)
      for (const settle of [rejectAllRevisions, acceptAllRevisions])
        expect(await act(open(xml), settle)).not.toMatch(CHANGE)
    })

  it('the marks of a file are listed, settled and kept by an edit beside them', async () => {
    const body =
      table(row(p('Gone', '', del('Bob')) + p('New', '', ins('Bob', 10)) + p('End'))) + TAIL
    expect(await look(body, acceptAllRevisions)).toEqual([':GoneNew', ':End', ':Tail'])
    expect(await look(body, rejectAllRevisions)).toEqual([':Gone', ':NewEnd', ':Tail'])
    expect(await act(body, acceptAllRevisions)).not.toMatch(CHANGE)
    const typed = await act(body, (editor) =>
      editor.commands.insertContentAt(after(editor, 'New'), 'er'),
    )
    await act(body, ({ view }) => {
      expect(view.dom.querySelector('td .doc-para-mark-del')?.textContent).toBe('Gone')
      expect(view.dom.querySelector('td .doc-para-mark-ins')?.textContent).toBe('New')
    })
    expect(typed).toContain(del('Bob'))
    expect(typed).toContain(ins('Bob', 10))
  })
})
