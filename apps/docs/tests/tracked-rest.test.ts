// SPDX-License-Identifier: Apache-2.0
// Tracked changes beyond the body's own paragraphs (docs-word-fidelity.md, 10): paragraphs of table
// cells, two authors' changes on one row, table or picture, properties, and an agent's edits.
import {
  acceptAllRevisions,
  applyRevisions,
  applyRevisionsBy,
  collectRevisions,
  rejectAllRevisions,
  type RevisionRange,
} from '@gladoffice/docs-core/editor/revisions'
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { TextSelection } from '@tiptap/pm/state'
import { CellSelection, deleteTable, mergeCells } from '@tiptap/pm/tables'
import { describe, expect, it } from 'vitest'
import { replaceBlockRange } from '@gladoffice/docs-core/ai/protocol'
import {
  applyRevisionSelection,
  type RevisionSelector,
} from '@gladoffice/docs-core/ai/revision-ops'
import {
  deleteCells,
  splitCellsInto,
  splitTableAtSelection,
  deleteRow,
} from '@gladoffice/docs-core/editor/table-ops'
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

  it('a table whose rows different authors deleted goes with the last of them', async () => {
    const change = `<w:tblPrChange ${by('Bob', 7)}><w:tblPr/></w:tblPrChange>`
    for (const tblPr of ['', change]) {
      const rows = row(p('One'), del('Ann', 1)) + row(p('Two'), del('Bob', 2))
      const body = p('Head') + table(rows, tblPr) + TAIL
      expect(await look(body, acceptAllRevisions)).toEqual([':Head', ':Tail'])
      expect(await act(body, acceptAllRevisions)).not.toContain('<w:tbl>')
      expect(await look(body, rejectAllRevisions)).toEqual([':Head', ':One', ':Two', ':Tail'])
    }
  })

  for (const [mode, mark, all] of [
    ['accept', del, acceptAllRevisions],
    ['reject', ins, rejectAllRevisions],
  ] as const) {
    const body =
      p('Head ', '', mark('Ann', 1)) +
      table(row(p('One'), mark('Ann', 2)) + row(p('Two'), mark('Bob', 3))) +
      p('Next', '<w:jc w:val="center"/>') +
      p('Else', '', mark('Ann', 4)) +
      TAIL
    const changes = (editor: Editor) => collectRevisions(editor.state.doc)
    const one = (editor: Editor, at: number, how: 'accept' | 'reject' = mode) =>
      applyRevisions(editor, [changes(editor).at(at)!], how)
    const kept = [':Head ', ':One', ':Two', 'center:Next']

    it(`${mode} one by one joins a paragraph over a table that goes too, as all at once does`, async () => {
      const settled = await act(body, all)
      expect(await look(body, all)).toEqual(['center:Head Next', ':ElseTail'])
      for (const at of [0, -1])
        expect(
          await act(body, (editor) => {
            for (let left = 4; left > 0; left--) {
              expect(changes(editor)).toHaveLength(left)
              one(editor, at)
            }
            expect(changes(editor)).toEqual([])
          }),
        ).toBe(settled)
      // a file saved in between still has the change
      expect(await act(open(await act(body, (editor) => one(editor, 0))), all)).toBe(settled)
    })

    it(`${mode} of a paragraph's mark is over when the table after it stays`, async () => {
      const xml = await act(body, (editor) => {
        one(editor, 0)
        one(editor, 0, mode === 'accept' ? 'reject' : 'accept')
        one(editor, 0)
        expect(texts(editor).slice(0, 3)).toEqual([':Head ', ':One', 'center:Next'])
        all(editor)
        expect(texts(editor)).toEqual([':Head ', ':One', 'center:Next', ':ElseTail'])
      })
      expect(xml).not.toMatch(CHANGE)
    })

    it.each([false, true])(
      `${mode} of a paragraph's mark goes on in the line Enter makes (Track Changes: %s)`,
      async (isTracked) => {
        await act(body, (editor) => {
          one(editor, 0)
          if (isTracked) track(editor)
          editor.commands.setTextSelection(after(editor, 'Head '))
          editor.commands.splitBlock()
          editor.storage.trackChanges.enabled = false
          one(editor, -1)
          expect(texts(editor)).toEqual([':Head ', ':', ':One', ':Two', 'center:Next', ':ElseTail'])
          const rows = changes(editor).filter(({ kind }) => kind.startsWith('row'))
          expect(rows).toHaveLength(2)
          applyRevisions(editor, rows, mode)
          expect(texts(editor)).toEqual([':Head ', 'center:Next', ':ElseTail'])
        })
      },
    )

    for (const [name, edit] of [
      ['the table is deleted by hand', ({ state, view }) => deleteTable(state, view.dispatch)],
      [
        'a paragraph comes between',
        ({ state, view }) => {
          const line = state.schema.nodes.docParagraph!.create()
          view.dispatch(state.tr.insert(state.doc.firstChild!.nodeSize, line))
        },
      ],
    ] as Array<[string, (editor: Editor) => void]>)
      it(`${mode} of a paragraph's mark never comes back or joins later when ${name}`, async () => {
        const xml = await act(body, (editor) => {
          one(editor, 0)
          const waiting = editor.state.doc
          const step = () => editor.view.dispatch(closeHistory(editor.state.tr))
          editor.commands.setTextSelection(after(editor, 'One'))
          step()
          edit(editor)
          step()
          const now = texts(editor)
          expect(changes(editor).filter(({ from }) => from < after(editor, 'Head '))).toEqual([])
          one(editor, -1)
          expect(texts(editor)).toEqual([...now.slice(0, -2), ':ElseTail'])
          editor.commands.undo()
          editor.commands.undo()
          expect(editor.state.doc.eq(waiting)).toBe(true)
          expect(texts(editor)).toEqual([...kept, ':Else', ':Tail'])
          edit(editor)
          all(editor)
          expect(texts(editor)[0]).toBe(':Head ')
        })
        expect(xml).not.toMatch(CHANGE)
      })
  }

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
    [
      'a paragraph, only what the editor has no field for',
      p(
        'Text',
        `<w:kinsoku/><w:jc w:val="right"/>${change('pPr', '<w:kinsoku w:val="0"/><w:jc w:val="right"/>')}`,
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
            /^original|^tblPrSettled$|^pPrRejected$/.test(key) ? null : value,
          )
        })
        return JSON.parse(doc)
      }
      expect(await shown(body, acceptAllRevisions)).toEqual(await shown(open(accepted)))
      expect(await shown(body, rejectAllRevisions)).toEqual(await shown(open(rejected)))
    })

  const level = (n: number) => `<w:outlineLvl w:val="${n}"/>`
  const item = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'
  const heading = '<w:pStyle w:val="Heading1"/>'
  for (const [name, now, old] of [
    ['taken away', level(1), ''],
    ['given back', '', level(0)],
    ['of a heading style again', level(1), heading],
    ['in place of a heading style', heading, level(1)],
    ['of a list item', item + level(1), item + level(2)],
  ] as const)
    it(`a rejected outline level is that of the reopened file: ${name}`, async () => {
      const outline = (editor: Editor) => {
        const { type, attrs } = editor.state.doc.firstChild!
        return [type.name, attrs.level, attrs.outlineOnly]
      }
      const body = p('Text', now + change('pPr', old)) + TAIL
      let live: unknown
      const xml = await act(body, (editor) => {
        rejectAllRevisions(editor)
        live = outline(editor)
      })
      await act(xml.slice('<w:body>'.length), (editor) => {
        expect(live).toEqual(outline(editor))
      })
      // and recorded by the editor itself, saved and reopened
      const pending = await act(p('Text', old) + TAIL, (editor) => {
        track(editor)
        live = outline(editor)
        editor.commands.setNode('docParagraph', { level: null, numId: null, outlineOnly: null })
      })
      await act(pending.slice('<w:body>'.length), (editor) => {
        rejectAllRevisions(editor)
        expect(outline(editor)).toEqual(live)
      })
    })

  describe('a rejected change of a property Docs has no field for', () => {
    const old = '<w:kinsoku w:val="0"/>'
    const text = (jc: string) =>
      p('Text', `<w:kinsoku/><w:jc w:val="right"/>${change('pPr', `${old}<w:jc w:val="${jc}"/>`)}`)
    const center = (editor: Editor) => {
      editor.commands.setTextSelection(after(editor, 'Te'))
      editor.commands.updateAttributes('docParagraph', { align: 'center' })
    }
    const split = (editor: Editor) => {
      editor.commands.setTextSelection(after(editor, 'Te'))
      editor.commands.splitBlock()
    }
    const byAnn = (editor: Editor) => {
      track(editor)
      center(editor)
    }
    const EDITS: Record<string, ((editor: Editor) => void)[]> = {
      'then centred': [rejectAllRevisions, center],
      'centred before': [center, rejectAllRevisions],
      'centred by another author before': [byAnn, rejectAllRevisions],
      'then centred while tracking': [rejectAllRevisions, byAnn],
      'then centred while tracking, and rejected': [rejectAllRevisions, byAnn, rejectAllRevisions],
      'then centred while tracking, and accepted': [rejectAllRevisions, byAnn, acceptAllRevisions],
      'then split': [rejectAllRevisions, split],
    }
    for (const [name, steps] of Object.entries(EDITS))
      it(`stays rejected, in a cell too: ${name}`, async () => {
        for (const jc of ['right', 'left'])
          for (const body of [text(jc) + TAIL, table(row(text(jc))) + TAIL]) {
            const xml = await act(body, (editor) => steps.forEach((step) => step(editor)))
            const now = xml.replace(/<w:pPrChange.*?<\/w:pPrChange>/g, '')
            expect(now).toContain(old)
            expect(now).not.toContain('<w:kinsoku/>')
          }
      })
  })

  describe('a rejected change in a right-to-left paragraph', () => {
    const extraStylesXml =
      '<w:style w:type="paragraph" w:styleId="Rtl"><w:name w:val="Rtl"/><w:pPr><w:bidi/></w:pPr></w:style>'
    const align = (value: string) => (editor: Editor) => {
      editor.commands.setTextSelection(after(editor, 'Te'))
      editor.commands.updateAttributes('docParagraph', { align: value })
    }
    // w:jc left is the right side of such a paragraph
    for (const [name, own] of [
      ['of its style', '<w:pStyle w:val="Rtl"/>'],
      ['of its own', '<w:bidi/>'],
    ] as const)
      it(`keeps left and right on their sides, in a cell too: direction ${name}`, async () => {
        const text = p(
          'Text',
          `${own}<w:jc w:val="center"/>${change('pPr', `${own}<w:kinsoku w:val="0"/><w:jc w:val="left"/>`)}`,
        )
        for (const bodyXml of [text + TAIL, table(row(text)) + TAIL])
          for (const [steps, jc] of [
            [[rejectAllRevisions], 'left'],
            [[rejectAllRevisions, align('left')], 'right'],
            [[rejectAllRevisions, align('center'), align('right')], 'left'],
            [[align('left'), rejectAllRevisions], 'left'],
          ] as const) {
            const act = (editor: Editor) => {
              steps.forEach((step) => step(editor))
              expect(texts(editor)[0]).toBe(`${jc === 'left' ? 'right' : 'left'}:Text`)
            }
            const { xml } = saved(await editAndSave({ bodyXml, extraStylesXml }, act))
            expect(xml).toContain(`<w:jc w:val="${jc}"/>`)
            expect(xml).toContain('<w:kinsoku w:val="0"/>')
          }
      })
  })

  it('rejecting an exact row height removes the cell clip', async () => {
    const height = '<w:trHeight w:val="900" w:hRule="exact"/>' + change('trPr', '')
    await act(table(row(p('Row'), height)) + TAIL, (editor) => {
      const clip = () => editor.view.dom.querySelector('.cell-clip')
      expect(clip()).toBeTruthy()
      rejectAllRevisions(editor)
      expect(clip()).toBeNull()
    })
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

it('a deleted mark joins its paragraph with the next past the end of a bookmark between them', async () => {
  const xml = await act(
    `<w:p>${run('One')}<w:bookmarkStart w:id="5" w:name="here"/>${run('Two')}</w:p>` +
      p('Three', '', del('Bob')) +
      '<w:bookmarkEnd w:id="5"/>' +
      p('Four') +
      TAIL,
    (editor) => {
      acceptAllRevisions(editor)
      expect(texts(editor)).toEqual([':OneTwo', ':ThreeFour', ':Tail'])
    },
  )
  expect(xml).toMatch(/bookmarkStart w:id="5".*Two.*Three.*bookmarkEnd w:id="5"/s)
})

it('a joined paragraph never comes to stand in a range of deleted custom XML', async () => {
  const mark = (end: string) => `<w:customXmlDelRange${end} ${by('Bob', 5)}/>`
  const body = p('Three', '', del('Bob')) + mark('Start') + mark('End') + p('Four') + TAIL
  expect(await act(body, acceptAllRevisions)).toMatch(/RangeStart[^>]*><w:customXmlDelRangeEnd/)
})

it('Enter before a bookmarked paragraph keeps the bookmark in the saved file', async () => {
  const named = `<w:bookmarkStart w:id="5" w:name="here"/>${run('Two')}<w:bookmarkEnd w:id="5"/>`
  const cell = table(row(`${p('One')}<w:p>${named}</w:p>`))
  for (const isTracked of [true, false]) {
    const xml = await act(cell + TAIL, (editor) => {
      if (isTracked) track(editor)
      editor.commands.setTextSelection(after(editor, 'Two', 0))
      editor.commands.splitBlock()
    })
    expect(xml, String(isTracked)).toMatch(/w:name="here"/)
    await act(xml.slice('<w:body>'.length), (editor) => {
      rejectAllRevisions(editor)
      const names: unknown[] = []
      editor.state.doc.descendants(
        ({ attrs }) => void (attrs.bookmarks && names.push(attrs.bookmarks)),
      )
      expect(names).toEqual([['here']])
    })
  }
})

describe('a move', () => {
  const range = (side: string, id: number, inner: string) =>
    `<w:move${side}RangeStart w:id="${id}" w:name="move1" ${by('Bob').replace(/^\S+ /, '')}/>${inner}<w:move${side}RangeEnd w:id="${id}"/>`
  const moved = (side: string) => `<w:move${side} ${by('Bob')}>${run('Moved')}</w:move${side}>`
  const body =
    `<w:p>${run('One')}${range('From', 1, moved('From'))}</w:p>` +
    `<w:p>${run('Two')}${range('To', 2, moved('To'))}</w:p>${range('To', 3, TAIL)}`

  for (const [mode, settle] of [
    ['accepted', acceptAllRevisions],
    ['rejected', rejectAllRevisions],
  ] as const)
    it(`${mode} leaves no mark of where it began or ended`, async () => {
      expect(await act(body, settle)).not.toMatch(/<w:move/)
    })

  it('settled beside a pending one takes only the marks of its own range', async () => {
    const whole = (side: string, id: number, text: string) =>
      range(side, id, `<w:p><w:move${side} ${by('Bob')}>${run(text)}</w:move${side}></w:p>`)
    const two = `${whole('From', 1, 'Moved')}${whole('From', 2, 'Other')}<w:p>${run('One')}</w:p>`
    const xml = await act(two + TAIL, (editor) => {
      const { doc } = editor.state
      const first = collectRevisions(doc).filter((r) => doc.textBetween(r.from, r.to) === 'Moved')
      applyRevisions(editor, first, 'reject')
    })
    expect(xml.match(/<w:moveFromRange\w+ w:id="\d+"/g)).toEqual([
      '<w:moveFromRangeStart w:id="2"',
      '<w:moveFromRangeEnd w:id="2"',
    ])
  })

  it('to between two paragraphs, partly deleted and rejected from its end, leaves no paragraph', async () => {
    const part = (text: string, inner = run(text)) => `<w:moveTo ${by('Bob')}>${inner}</w:moveTo>`
    const struck = `<w:del ${by('Ann', 8)}><w:r><w:delText>two</w:delText></w:r></w:del>`
    const body =
      p('Before') +
      `<w:p><w:pPr><w:rPr><w:moveTo ${by('Bob')}/></w:rPr></w:pPr>${range('To', 1, part('one') + part('', struck) + part('three'))}</w:p>`.replace(
        /(<w:moveToRangeEnd[^>]*>)<\/w:p>/,
        '</w:p>$1',
      )
    await act(body + TAIL, (editor) => {
      for (let left = 9; left && collectRevisions(editor.state.doc).length; left--)
        applyRevisions(editor, collectRevisions(editor.state.doc).slice(-1), 'reject')
      expect(texts(editor)).toEqual([':Before', ':Tail'])
    })
  })

  it('that stays pending keeps the marks of its range', async () => {
    const xml = await act(body, (editor) =>
      editor.commands.insertContentAt(after(editor, 'Tail'), '!'),
    )
    expect(xml).toContain(range('From', 1, moved('From')))
  })
})

describe('the cells of a row', () => {
  const cell = (text: string, tcPr = '') =>
    `<w:tc><w:tcPr><w:tcW w:w="900" w:type="dxa"/>${tcPr}</w:tcPr>${p(text)}</w:tc>`
  const grid = (columns: number, rows: string) =>
    `<w:tbl><w:tblPr/><w:tblGrid>${'<w:gridCol w:w="900"/>'.repeat(columns)}</w:tblGrid>${rows}</w:tbl>`
  const words = (editor: Editor) => texts(editor).join(' ').match(/K\d/g) ?? []
  const START =
    grid(2, `<w:tr>${cell('K1')}${cell('K2')}</w:tr><w:tr>${cell('K3')}${cell('K4')}</w:tr>`) + TAIL

  const paste = (editor: Editor, html: string) =>
    editor.view.pasteHTML(html, new Event('paste') as ClipboardEvent)
  const TABLE = '<table><tr><td><b>Red</b></td><td>Blue</td></tr></table>'
  const RICH = START.replace(
    p('K1'),
    '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>K1</w:t></w:r></w:p>' + IMAGE_PARAGRAPH_XML,
  ).replace(p('K2'), p('K2', '<w:jc w:val="center"/>'))
  const pasteRow = (editor: Editor, html = TABLE) => {
    const { tr, doc } = editor.state
    const at = (word: string) => doc.resolve(after(editor, word)).before(-1)
    editor.view.dispatch(tr.setSelection(CellSelection.create(doc, at('K1'), at('K2'))))
    paste(editor, html)
  }
  const trackedPaste = (editor: Editor) => {
    track(editor)
    pasteRow(editor)
  }

  it('Reject All restores the contents of cells overwritten by a table', async () => {
    await act(RICH, (editor) => {
      const row = editor.state.doc.firstChild!.firstChild!
      trackedPaste(editor)
      expect(editor.state.doc.textContent).toContain('Red')
      rejectAllRevisions(editor)
      editor.state.doc.firstChild!.firstChild!.forEach((cell, _, i) => {
        expect(cell.content.toJSON()).toEqual(row.child(i).content.toJSON())
      })
    })
  })

  it('Accept All gives the same cells as pasting without tracking', async () => {
    const accepted = await act(RICH, (editor) => {
      trackedPaste(editor)
      acceptAllRevisions(editor)
    })
    expect(accepted).toBe(await act(RICH, (editor) => pasteRow(editor)))
  })

  it('a web list fills the selection and leaves the next row untouched', async () => {
    await act(START, (editor) => {
      const { doc } = editor.state
      track(editor)
      pasteRow(editor, '<ul><li>Red</li><li>Blue</li></ul>')
      expect(editor.state.doc.firstChild!.lastChild!.eq(doc.firstChild!.lastChild!)).toBe(true)
      expect(editor.state.doc.textContent.match(/Red/g)).toHaveLength(2)
      rejectAllRevisions(editor)
      expect(texts(editor)).toEqual([':K1', ':K2', ':K3', ':K4', ':Tail'])
    })
  })

  it('one Undo and Redo take the paste and its record together', async () => {
    await act(START, (editor) => {
      const { doc } = editor.state
      trackedPaste(editor)
      const pasted = editor.state.doc
      expect(collectRevisions(pasted)).not.toHaveLength(0)
      editor.commands.undo()
      expect(editor.state.doc.eq(doc)).toBe(true)
      editor.commands.redo()
      expect(editor.state.doc.eq(pasted)).toBe(true)
    })
  })

  it('a saved paste can still be rejected or accepted after reopening', async () => {
    const { bytes } = saved(await editAndSave({ bodyXml: RICH, withImage: true }, trackedPaste))
    const rejected = saved(await editAndSave(bytes, rejectAllRevisions)).xml
    expect(rejected).toMatch(/<w:b\b[^>]*\/>.*K1.*<w:drawing.*center.*K2/)
    expect(rejected).not.toMatch(/Red|Blue/)
    const accepted = saved(await editAndSave(bytes, acceptAllRevisions)).xml
    expect(accepted).toMatch(/Red.*Blue/)
    expect(accepted).not.toMatch(/K1|K2|<w:drawing|center/)
  })

  it('a growing paste records the old cells and the new row', async () => {
    await act(START, (editor) => {
      track(editor)
      editor.commands.setTextSelection(after(editor, 'K4'))
      paste(editor, '<table><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></table>')
      expect(editor.state.doc.firstChild!.childCount).toBe(3)
      rejectAllRevisions(editor)
      expect(texts(editor)).toEqual([':K1', ':K2', ':', ':K3', ':K4', ':B', ':Tail'])
    })
  })

  it('a paste over a matching merged cell restores its text once', async () => {
    const merged = START.replace(cell('K1') + cell('K2'), cell('K1', '<w:gridSpan w:val="2"/>'))
    await act(merged, (editor) => {
      track(editor)
      editor.commands.setTextSelection(after(editor, 'K1'))
      paste(editor, '<table><tr><td colspan="2">Red</td></tr></table>')
      expect(editor.state.doc.textContent).toContain('Red')
      rejectAllRevisions(editor)
      expect(texts(editor)).toEqual([':K1', ':K3', ':K4', ':Tail'])
    })
  })

  it('a pasted vertical merge at the bottom right stays selected and reopens merged', async () => {
    const { bytes } = saved(
      await editAndSave(START, (editor) => {
        track(editor)
        const { tr, doc } = editor.state
        const at = (word: string) => doc.resolve(after(editor, word)).before(-1)
        editor.view.dispatch(tr.setSelection(CellSelection.create(doc, at('K1'), at('K4'))))
        paste(editor, '<table><tr><td>A</td><td rowspan="2">B</td></tr><tr><td>C</td></tr></table>')
        expect((editor.state.selection as CellSelection).$headCell.nodeAfter!.textContent).toBe('B')
      }),
    )
    await editAndSave(bytes, (editor) => {
      const row = editor.state.doc.firstChild!.firstChild!
      expect(row.lastChild!.attrs.rowspan).toBe(2)
      expect(row.lastChild!.textContent).toBe('B')
    })
  })

  it('a vertical merge moved by a paste does not pair cells in different columns below it', async () => {
    const body = START.replace(cell('K2'), cell('K2', '<w:vMerge w:val="restart"/>')).replace(
      cell('K4'),
      cell('', '<w:vMerge/>'),
    )
    await act(body, (editor) => {
      track(editor)
      editor.commands.setTextSelection(after(editor, 'K1'))
      paste(editor, '<table><tr><td rowspan="2">A</td><td>B</td></tr><tr><td>C</td></tr></table>')
      rejectAllRevisions(editor)
      expect(texts(editor)).toEqual([':A', ':B', ':C', ':Tail'])
    })
  })

  it('a cell inserted beside a replacement is not paired with a deleted one', async () => {
    await act(START, (editor) => {
      track(editor)
      const { tr, doc } = editor.state
      const [a, b] = doc.firstChild!.firstChild!.children
      const start = doc.resolve(after(editor, 'K1')).before(-1)
      const other = doc.firstChild!.lastChild!
      editor.view.dispatch(
        tr
          .delete(start + a!.nodeSize, start + a!.nodeSize + b!.nodeSize)
          .replaceWith(start, start + a!.nodeSize, other.firstChild!)
          .insert(start + other.firstChild!.nodeSize, other.lastChild!),
      )
      rejectAllRevisions(editor)
      expect(words(editor)).toEqual(['K1', 'K4', 'K3', 'K4'])
    })
  })

  it("another author's insertion stays theirs under a paste", async () => {
    const body = START.replace(run('K1'), `<w:ins ${by('Bob')}>${run('K1')}</w:ins>`)
    await act(body, (editor) => {
      trackedPaste(editor)
      applyRevisionsBy(editor, 'Ann', 'reject')
      expect(words(editor)).toEqual(['K1', 'K2', 'K3', 'K4'])
      expect(collectRevisions(editor.state.doc).map(({ author }) => author)).toEqual(['Bob'])
    })
  })

  it('a paste that would split a cell across rows leaves the table intact', async () => {
    await act(START + p('Title', '<w:pStyle w:val="Heading1"/>'), (editor) => {
      track(editor)
      const { doc } = editor.state
      const copy = TextSelection.create(doc, after(editor, 'Tail', 0), after(editor, 'Title'))
      editor.commands.setTextSelection(after(editor, 'K1', 1))
      editor.view.dispatch(editor.state.tr.replaceSelection(copy.content()))
      expect(editor.state.doc.eq(doc)).toBe(true)
    })
  })

  for (const [name, command, to] of [
    ['merged side by side', mergeCells, 'K2'],
    ['merged one under another', mergeCells, 'K3'],
    ['merged and split', splitCellsInto(1, 3, true), 'K2'],
    ['shifted left', deleteCells('shiftLeft'), 'K1'],
    ['shifted up', deleteCells('shiftUp'), 'K1'],
    ['taken into a second table', splitTableAtSelection(), 'K3'],
  ] as const)
    it(`${name} while tracking: Reject All loses no word that was moved`, async () => {
      await act(START, (editor) => {
        track(editor)
        const { tr, doc } = editor.state
        const at = (word: string) => doc.resolve(after(editor, word)).before(-1)
        const from = name.startsWith('taken') ? at(to) : at('K1')
        editor.view.dispatch(tr.setSelection(CellSelection.create(doc, from, at(to))))
        expect(command(editor.state, editor.view.dispatch)).toBe(true)
        const moved = words(editor)
        expect(moved.length).toBeGreaterThan(2)
        rejectAllRevisions(editor)
        expect(new Set(words(editor))).toEqual(new Set(moved))
      })
    })

  const span = '<w:gridSpan w:val="3"/>'
  const old = (pr: string) => `<w:tcPrChange ${by('Ann')}><w:tcPr>${pr}</w:tcPr></w:tcPrChange>`
  const added = `<w:cellIns ${by('Ann')}/>`
  const split = cell('K1', old(span)).replace('</w:tc>', p('K2') + p('K3') + '</w:tc>')
  const typed = (text: string, tcPr = added + old(added)) =>
    cell(text, tcPr).replace(run(text), `<w:ins ${by('Ann')}>${run(text)}</w:ins>`)
  const parts = split + typed('K2') + typed('K3')
  const row2 = `<w:tr>${cell('K4')}${cell('K5')}${cell('K6')}</w:tr>`
  const body = grid(3, `<w:tr>${parts}</w:tr>${row2}`) + TAIL
  const LATER = (xml: string) => xml.replaceAll('T00:00:00Z', 'T09:00:00Z')
  const SETTLE = { accept: acceptAllRevisions, reject: rejectAllRevisions }

  for (const mode of ['accept', 'reject'] as const)
    it(`${mode} of any one change of a split settles all of it, and one Undo takes it back`, async () => {
      const all = await act(body, SETTLE[mode])
      for (let i = 0; i < 5; i++) {
        const xml = await act(body, (editor) => {
          const { doc } = editor.state
          const changes = collectRevisions(doc)
          expect(changes).toHaveLength(5)
          applyRevisions(editor, [changes[i]!], mode)
          expect(collectRevisions(editor.state.doc)).toEqual([])
          editor.commands.undo()
          expect(editor.state.doc.eq(doc)).toBe(true)
          editor.commands.redo()
        })
        expect(xml).toBe(all)
      }
    })

  it('a split as Word writes it: rejected by one cell, it keeps the struck words of the first', async () => {
    const struck = (text: string) =>
      `<w:p><w:del ${by('Ann')}>${run(text).replaceAll('w:t', 'w:delText')}</w:del></w:p>`
    const first = cell('K1', old(span)).replace('</w:tc>', `${struck('K2')}${struck('K3')}</w:tc>`)
    const word = grid(3, `<w:tr>${first}${typed('K2')}${typed('K3')}</w:tr>${row2}`) + TAIL
    const partial = await act(word, (editor) => {
      const cells = collectRevisions(editor.state.doc).filter(({ kind }) => kind === 'cellIns')
      applyRevisions(editor, [cells[1]!], 'reject')
      expect(words(editor)).toEqual(['K1', 'K2', 'K3', 'K4', 'K5', 'K6'])
      expect(collectRevisions(editor.state.doc).map(({ kind }) => kind)).toEqual(['del', 'del'])
    })
    expect(await act(open(partial), rejectAllRevisions)).toBe(await act(word, rejectAllRevisions))
  })

  it('a file that no longer tells the split empties a rejected cell', async () => {
    const parts = cell('K1') + cell('K2', added) + cell('K3', added)
    await act(grid(3, `<w:tr>${parts}</w:tr>${row2}`) + TAIL, (editor) => {
      applyRevisions(editor, [collectRevisions(editor.state.doc)[0]!], 'reject')
      expect(words(editor)).toEqual(['K1', 'K3', 'K4', 'K5', 'K6'])
      expect(collectRevisions(editor.state.doc)).toHaveLength(1)
    })
  })

  it("a cell inserted beside a split, and another author's in it, are settled apart", async () => {
    const two =
      cell('K1', old('<w:gridSpan w:val="2"/>')) + typed('K2', added) + typed('K3', LATER(added))
    await act(grid(3, `<w:tr>${two}</w:tr>${row2}`) + TAIL, (editor) => {
      const { doc } = editor.state
      applyRevisions(editor, [collectRevisions(doc).at(-1)!], 'accept')
      expect(collectRevisions(editor.state.doc)).toHaveLength(2)
      editor.commands.undo()
      applyRevisions(editor, [collectRevisions(doc)[1]!], 'reject')
      expect(words(editor)).toEqual(['K1', 'K3', 'K4', 'K5', 'K6'])
      expect(collectRevisions(editor.state.doc).map(({ kind }) => kind)).toEqual(['cellIns'])
    })
    const bobs = cell('K3', `<w:cellIns ${by('Bob')}/>`)
    const shared = grid(3, `<w:tr>${split + cell('K2', added) + bobs}</w:tr>${row2}`) + TAIL
    await act(shared, (editor) => {
      applyRevisionsBy(editor, 'Bob', 'accept')
      expect(collectRevisions(editor.state.doc).map(({ author }) => author)).toEqual(['Ann', 'Ann'])
    })
    await act(shared, (editor) => {
      rejectAllRevisions(editor)
      expect(editor.state.doc.firstChild!.firstChild!.childCount).toBe(1)
    })
  })

  /** rejects one change of the first row at a time: the span, then the last inserted cell */
  const rejectOne = async (body: string, look: (editor: Editor) => void) => {
    for (const kind of ['tablePrChange', 'cellIns'])
      await act(body, (editor) => {
        const found = collectRevisions(editor.state.doc).filter((r) => r.kind === kind)
        applyRevisions(editor, [kind === 'cellIns' ? found.at(-1)! : found[0]!], 'reject')
        look(editor)
      })
  }

  it('an added cell split again without tracking keeps what is typed in its new half', async () => {
    const again = await act(body, (editor) => {
      const cells = editor.state.doc.firstChild!.firstChild!
      const second = 2 + cells.child(0).nodeSize
      editor.view.dispatch(
        editor.state.tr.setSelection(CellSelection.create(editor.state.doc, second)),
      )
      expect(splitCellsInto(1, 2, false)(editor.state, editor.view.dispatch)).toBe(true)
      const half = second + editor.state.doc.nodeAt(second)!.nodeSize
      editor.commands.insertContentAt(half + 2, 'Budget')
      expect(editor.state.doc.firstChild!.firstChild!.child(2).textContent).toBe('Budget')
    })
    await rejectOne(open(again), (editor) => expect(texts(editor)).toContain(':Budget'))
  })

  it('a cell beside a split whose middle is merged with the cell above keeps its place and words', async () => {
    const above = `<w:tr>${cell('K4')}${cell('K5')}${cell('K6')}${cell('K7')}</w:tr>`
    const four = grid(4, `${above}<w:tr>${parts}${typed('K8')}</w:tr>`) + TAIL
    await act(four, (editor) => {
      const { doc } = editor.state
      const row = 1 + doc.firstChild!.firstChild!.nodeSize
      const second = row + 1 + doc.nodeAt(row)!.child(0).nodeSize
      const above = 2 + doc.firstChild!.firstChild!.child(0).nodeSize
      editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(doc, above, second)))
      expect(mergeCells(editor.state, editor.view.dispatch)).toBe(true)
      const span = collectRevisions(editor.state.doc).find(({ kind }) => kind === 'tablePrChange')!
      const before = editor.state.doc
      applyRevisions(editor, [span], 'reject')
      expect(editor.state.doc.eq(before)).toBe(true)
    })
  })

  it("a fill of an added cell is settled apart, also in the split's own minute", async () => {
    const fill = `<w:shd w:val="clear" w:fill="FF0000"/>${added}${old(added)}`
    for (const tcPr of [fill, fill.replace(old(added), LATER(old(added)))]) {
      const filled = grid(3, `<w:tr>${split}${typed('K2', tcPr)}${typed('K3')}</w:tr>${row2}`)
      const xml = await act(filled + TAIL, (editor) => {
        const { doc } = editor.state
        const isFill = (r: RevisionRange) =>
          r.kind === 'tablePrChange' && doc.nodeAt(r.from)!.textContent === 'K2'
        applyRevisions(editor, [collectRevisions(doc).find(isFill)!], 'reject')
        expect(collectRevisions(editor.state.doc)).toHaveLength(4)
      })
      expect(xml).not.toContain('FF0000')
      expect(xml.match(/K\d/g)).toHaveLength(8)
    }
  })

  it('a split whose added cell holds words of another author, or untracked ones, loses none of them', async () => {
    for (const words of [`<w:ins ${by('Bob')}>${run('Mine')}</w:ins>`, run('Mine')]) {
      const held = typed('K2').replace('</w:p>', words + '</w:p>')
      const shared = grid(3, `<w:tr>${split}${held}${typed('K3')}</w:tr>${row2}`) + TAIL
      await rejectOne(shared, (editor) => expect(texts(editor)).toContain(':K2Mine'))
      await act(shared, (editor) => {
        const done = applyRevisionSelection(editor, { ids: ['r1'] }, 'reject')
        expect(done).toHaveProperty('error')
      })
    }
  })

  it('an agent that names one change of a split settles and counts all of it', async () => {
    for (const mode of ['accept', 'reject'] as const)
      for (const pick of [{ ids: ['r1'] }, { ids: ['r3'] }, { type: 'insertion' }] as const)
        await act(grid(3, `<w:tr>${parts}</w:tr>`) + TAIL, (editor) => {
          const done = applyRevisionSelection(editor, pick as RevisionSelector, mode)
          expect('entries' in done && done.entries.map(({ id }) => id)).toEqual([
            'r1',
            'r2',
            'r3',
            'r4',
            'r5',
          ])
          expect(collectRevisions(editor.state.doc)).toEqual([])
        })
  })

  const height = (author: string, was: string) =>
    `<w:trPr><w:trHeight w:val="300" w:hRule="exact"/><w:trPrChange ${by(author)}><w:trPr>${was}</w:trPr></w:trPrChange></w:trPr>`

  it('rejecting a cell fill keeps the current row height', async () => {
    const first = height('Bob', '<w:trHeight w:val="600" w:hRule="exact"/>')
    const red = cell('K1', '<w:shd w:fill="FF0000"/>' + old(''))
    const xml = await act(grid(2, `<w:tr>${first}${red}${cell('K2')}</w:tr>`) + TAIL, (editor) => {
      applyRevisionsBy(editor, 'Ann', 'reject')
      const clips = editor.view.dom.querySelectorAll<HTMLElement>('.cell-clip')
      expect(Array.from(clips, (clip) => clip.style.height)).toEqual(['20px', '20px'])
    })
    expect(xml).not.toContain('FF0000')
    expect(xml).toContain('trPrChange')
  })

  it("a pending split allows rejecting another row's height", async () => {
    const xml = await act(body.replace('</w:tr><w:tr>', '$&' + height('Bob', '')), (editor) => {
      applyRevisionsBy(editor, 'Bob', 'reject')
      expect(editor.view.dom.querySelector('.cell-clip')).toBeNull()
    })
    expect(xml).not.toMatch(/trHeight|trPrChange/)
    expect(xml).toContain('<w:cellIns ')
  })

  it("rejecting one author's row height updates the merged cell before reopening", async () => {
    const first = height('Ann', '<w:trHeight w:val="600" w:hRule="exact"/>')
    const merged = grid(
      2,
      `<w:tr>${first}${cell('K1', '<w:vMerge w:val="restart"/>')}${cell('K2')}</w:tr>` +
        `<w:tr>${height('Bob', '')}${cell('', '<w:vMerge/>')}${cell('K4')}</w:tr>`,
    )
    const clip = (editor: Editor) =>
      editor.view.dom.querySelector<HTMLElement>('td[rowspan] .cell-clip')
    const { bytes } = saved(
      await editAndSave(merged + TAIL, (editor) => {
        expect(clip(editor)).toBeTruthy()
        applyRevisionsBy(editor, 'Bob', 'reject')
        expect(clip(editor)).toBeNull()
      }),
    )
    const { xml } = saved(
      await editAndSave(bytes, (editor) => {
        expect(clip(editor)).toBeNull()
        applyRevisionsBy(editor, 'Ann', 'reject')
        expect(clip(editor)).toBeNull()
      }),
    )
    expect(xml).toBe(await act(merged + TAIL, rejectAllRevisions))
    await act(merged + TAIL, (editor) => {
      applyRevisionsBy(editor, 'Ann', 'reject')
      expect(clip(editor)!.style.height).toBe('60px')
      applyRevisionsBy(editor, 'Bob', 'reject')
      expect(clip(editor)).toBeNull()
    })
  })

  it('Reject All rejoins a split cell and keeps its original paragraphs', async () => {
    const xml = await act(body, (editor) => {
      rejectAllRevisions(editor)
      expect(collectRevisions(editor.state.doc)).toEqual([])
    })
    expect(xml).not.toMatch(/tcPrChange|cellIns/)
    expect(xml).toContain(span)
    expect(xml.match(/<w:tc>/g)).toHaveLength(4)
    expect(xml.match(/K\d/g)).toEqual(['K1', 'K2', 'K3', 'K4', 'K5', 'K6'])
  })

  const first = (text: string, columns: number) =>
    cell(text, old(`<w:gridSpan w:val="${columns}"/>`))
  const second = first('K4', 2) + typed('K5')
  const five = `<w:tr>${'abcde'.replace(/./g, (letter) => cell(letter))}</w:tr>`
  for (const [name, rows, columns, spans] of [
    ['two splits in one row', `<w:tr>${parts}${second}</w:tr>${five}`, 5, [3, 2]],
    ['two splits in a table of one row', `<w:tr>${parts}${second}</w:tr>`, 5, [3, 2]],
    ['a split in a table of one row', `<w:tr>${parts}</w:tr>`, 3, [3]],
    [
      'a split beside a cell in a table of one row',
      `<w:tr>${cell('a')}${second}</w:tr>`,
      3,
      [1, 2],
    ],
  ] as const)
    it(`${name}: Reject rejoins each by itself, and Reject All all of them`, async () => {
      const file = grid(columns, rows) + TAIL
      const shape = (editor: Editor) =>
        editor.state.doc.firstChild!.firstChild!.children.map(({ attrs }) => {
          expect(attrs.colwidth).toHaveLength(attrs.colspan)
          return attrs.colspan
        })
      const all = await act(file, (editor) => {
        rejectAllRevisions(editor)
        expect(shape(editor)).toEqual(spans)
      })
      expect(all).not.toMatch(CHANGE)
      await act(open(all), (editor) => {
        expect(shape(editor)).toEqual(spans)
      })
      // one change of the last split, then in the saved file one of what is left
      const last = (editor: Editor) =>
        applyRevisions(editor, [collectRevisions(editor.state.doc).at(-1)!], 'reject')
      const partial = await act(file, (editor) => {
        const before = collectRevisions(editor.state.doc).length
        last(editor)
        expect(collectRevisions(editor.state.doc)).toHaveLength(before - (spans.at(-1)! * 2 - 1))
      })
      const splits = spans.filter((columns) => columns > 1).length
      expect(await act(open(partial), splits > 1 ? last : () => {})).toBe(all)
    })

  it('a table of one row: words of others in an added cell, and a cell inserted later, stay', async () => {
    for (const words of [`<w:ins ${by('Bob')}>${run('Mine')}</w:ins>`, run('Mine')]) {
      const held = typed('K2').replace('</w:p>', words + '</w:p>')
      const row = `<w:tr>${split}${held}${typed('K3')}</w:tr>`
      await rejectOne(grid(3, row) + TAIL, (editor) => {
        expect(texts(editor)).toContain(':K2Mine')
      })
    }
    // a cell that spans three columns still, which the grid has no room for
    const wide = first('K1', 3).replace('<w:tcPrChange', `${span}$&`)
    await rejectOne(grid(3, `<w:tr>${wide}${typed('K2')}${typed('K3')}</w:tr>`) + TAIL, (editor) =>
      expect(words(editor)).toContain('K2'),
    )
    const later = `<w:tr>${first('K4', 2)}${typed('K5', added)}${typed('K6', LATER(added))}</w:tr>`
    await act(grid(3, later) + TAIL, (editor) => {
      applyRevisions(editor, [collectRevisions(editor.state.doc)[1]!], 'reject')
      expect(words(editor)).toEqual(['K4', 'K6'])
    })
  })

  it('moved over a column by a tracked change: Accept settles it, Reject leaves it and every word', async () => {
    const was = (name: string, old: string) =>
      `<w:${name}Change ${by('Ann')}><w:${name}>${old}</w:${name}></w:${name}Change>`
    const moved = `<w:trPr><w:gridBefore w:val="1"/>${was('trPr', '<w:gridAfter w:val="1"/>')}</w:trPr>`
    const body =
      grid(
        3,
        `<w:tr>${cell('K1')}${cell('K2')}${cell('K3')}</w:tr><w:tr>${moved}${cell('K4', was('tcPr', ''))}${cell('K5')}</w:tr>`,
      ) + TAIL
    for (const settle of [acceptAllRevisions, rejectAllRevisions]) {
      const xml = await act(body, settle)
      expect(xml.match(/K\d/g)).toEqual(['K1', 'K2', 'K3', 'K4', 'K5'])
      expect(CHANGE.test(xml)).toBe(settle === rejectAllRevisions)
    }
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
