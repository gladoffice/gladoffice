// SPDX-License-Identifier: Apache-2.0
// Tracked changes beyond the body's own paragraphs (docs-word-fidelity.md, 10): paragraphs of table
// cells, two authors' changes on one row, table or picture, properties, and an agent's edits.
import {
  acceptAllRevisions,
  applyRevisionsBy,
  collectRevisions,
  rejectAllRevisions,
} from '@gladoffice/docs-core/editor/revisions'
import type { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { deleteRow } from '@tiptap/pm/tables'
import { describe, expect, it } from 'vitest'
import { replaceBlockRange } from '@gladoffice/docs-core/ai/protocol'
import { IMAGE_PARAGRAPH_XML } from '../../../packages/docx-engine/tests/helpers/build-docx'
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
  saved(await editAndSave({ bodyXml: body, withImage: true }, edit)).xml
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

describe('two authors on one thing', () => {
  const both = ins('Ann', 1) + del('Bob', 2)

  it('a row inserted by one and deleted by another', async () => {
    const body = table(row(p('Stay')) + row(p('Row'), both)) + TAIL
    const rows = (editor: Editor) => editor.state.doc.firstChild!.childCount
    await act(body, (editor) => {
      expect(collectRevisions(editor.state.doc).map(({ author }) => author)).toEqual(['Bob'])
      applyRevisionsBy(editor, 'Bob', 'reject')
      expect(rows(editor)).toBe(2)
      expect(collectRevisions(editor.state.doc).map(({ author }) => author)).toEqual(['Ann'])
    })
    for (const settle of [acceptAllRevisions, rejectAllRevisions])
      expect(await look(body, settle)).toEqual([':Stay', ':Tail'])
    const kept = await act(body, (editor) => applyRevisionsBy(editor, 'Bob', 'reject'))
    expect(kept).toContain(ins('Ann', 1))
    expect(kept).not.toContain('<w:del ')
  })

  it("deleting another author's row keeps the insertion under it", async () => {
    const body = table(row(p('Stay')) + row(p('Row'), ins('Bob', 1))) + TAIL
    const xml = await act(body, (editor) => {
      track(editor)
      editor.commands.setTextSelection(after(editor, 'Row'))
      deleteRow(editor.state, editor.view.dispatch)
    })
    expect(xml).toMatch(/<w:trPr><w:ins [^>]*w:author="Bob"[^>]*\/><w:del [^>]*w:author="Ann"/)
  })

  const picture = IMAGE_PARAGRAPH_XML.replace(/^<w:p>|<\/w:p>$/g, '')
  const wrapped = (xml: string) =>
    `<w:ins ${by('Ann', 3)}><w:del ${by('Bob', 4)}>${xml}</w:del></w:ins>`

  it('a picture paragraph deleted while tracking is still there after saving', async () => {
    const xml = await act(`${p('Head')}<w:p>${picture}</w:p>${TAIL}`, (editor) => {
      track(editor)
      const { tr, doc } = editor.state
      const from = doc.firstChild!.nodeSize
      editor.view.dispatch(tr.delete(from, from + doc.child(1).nodeSize))
    })
    expect(xml).toMatch(/<w:rPr><w:del /)
    const count = async (settle: (editor: Editor) => void) => {
      let n = 0
      await act(open(xml), (editor) => {
        settle(editor)
        n = editor.state.doc.childCount
      })
      return n
    }
    expect(await count(rejectAllRevisions)).toBe(3)
    expect(await count(acceptAllRevisions)).toBe(2)
  })

  it('a picture inserted by one and deleted by another', async () => {
    const body = `${p('Head')}<w:p><w:pPr><w:rPr>${both}</w:rPr></w:pPr>${wrapped(picture)}</w:p>${TAIL}`
    const kept = await act(body, (editor) => {
      applyRevisionsBy(editor, 'Bob', 'reject')
      expect(editor.state.doc.childCount).toBe(3)
      expect(collectRevisions(editor.state.doc).map(({ author }) => author)).toEqual(['Ann'])
    })
    expect(kept).toContain('<w:drawing')
    expect(kept).toContain('<w:ins ')
    expect(kept).not.toMatch(/<w:del |"Bob"/)
    for (const settle of [acceptAllRevisions, rejectAllRevisions]) {
      const xml = await act(body, settle)
      expect(xml).not.toContain('<w:drawing')
      expect(xml).not.toMatch(CHANGE)
    }
  })
})

describe('properties', () => {
  const change = (name: string, old: string) =>
    `<w:${name}Change ${by('Bob')}><w:${name}>${old}</w:${name}></w:${name}Change>`

  for (const [name, body, old] of [
    [
      'a table',
      table(
        row(p('cell')),
        `<w:jc w:val="center"/>${change('tblPr', '<w:tblW w:w="900" w:type="dxa"/><w:jc w:val="right"/>')}`,
      ) + TAIL,
      '<w:jc w:val="right"/>',
    ],
    [
      'a row',
      table(
        row(
          p('cell'),
          `<w:trHeight w:val="900" w:hRule="atLeast"/>${change('trPr', '<w:trHeight w:val="400" w:hRule="atLeast"/>')}`,
        ),
      ) + TAIL,
      '<w:trHeight w:val="400" w:hRule="atLeast"/>',
    ],
    [
      'a cell',
      table(
        row(p('cell')).replace(
          '</w:tcPr>',
          `<w:vAlign w:val="center"/>${change('tcPr', '<w:tcW w:w="900" w:type="dxa"/><w:vAlign w:val="bottom"/>')}</w:tcPr>`,
        ),
      ) + TAIL,
      '<w:vAlign w:val="bottom"/>',
    ],
    [
      'a paragraph, also what the editor has no field for',
      p(
        'Text',
        `<w:jc w:val="center"/>${change('pPr', '<w:kinsoku w:val="0"/><w:jc w:val="right"/>')}`,
      ) + TAIL,
      '<w:kinsoku w:val="0"/>',
    ],
  ] as const)
    it(`${name}: the change is listed and settled`, async () => {
      await act(body, (editor) => {
        expect(collectRevisions(editor.state.doc)).toHaveLength(1)
      })
      const [accepted, rejected] = [
        await act(body, acceptAllRevisions),
        await act(body, rejectAllRevisions),
      ]
      expect(accepted).not.toMatch(CHANGE)
      expect(accepted).not.toContain(old)
      expect(rejected).not.toMatch(CHANGE)
      expect(rejected).toContain(old)
      // what stands in the editor is what the saved file gives
      const shown = async (xml: string, settle: (editor: Editor) => void = () => {}) => {
        let doc = ''
        await act(xml, (editor) => {
          settle(editor)
          doc = JSON.stringify(editor.getJSON(), (key, value) =>
            /^original|^tblPrSettled$/.test(key) ? null : value,
          )
        })
        return JSON.parse(doc)
      }
      expect(await shown(body, acceptAllRevisions)).toEqual(await shown(open(accepted)))
      expect(await shown(body, rejectAllRevisions)).toEqual(await shown(open(rejected)))
    })

  it('a row inserted by one and given a height by another: each settles alone', async () => {
    const height = `<w:trHeight w:val="900" w:hRule="atLeast"/>${ins('Ann', 1)}${change('trPr', '')}`
    const body = table(row(p('Stay')) + row(p('Row'), height)) + TAIL
    const bob = await act(body, (editor) => applyRevisionsBy(editor, 'Bob', 'reject'))
    expect(bob).toContain(ins('Ann', 1))
    expect(bob).not.toMatch(/trHeight|trPrChange/)
    const ann = await act(body, (editor) => applyRevisionsBy(editor, 'Ann', 'accept'))
    expect(ann).toContain('<w:trPrChange')
    expect(ann).toContain('w:val="900"')
    expect(ann).not.toContain('<w:ins ')
  })
})

describe('an agent', () => {
  it('that writes in an empty paragraph leaves nothing after Reject All', async () => {
    await act(p('Head') + p('', '<w:jc w:val="center"/>') + TAIL, (editor) => {
      const was = editor.getJSON()
      replaceBlockRange(
        editor,
        1,
        1,
        [{ type: 'docHeading', attrs: { level: 1 }, content: [{ type: 'text', text: 'New' }] }],
        { author: 'AI' },
      )
      expect(texts(editor)[1]).toContain('New')
      rejectAllRevisions(editor)
      expect(editor.getJSON()).toEqual(was)
    })
  })
})
