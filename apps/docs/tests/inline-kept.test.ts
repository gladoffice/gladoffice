// SPDX-License-Identifier: Apache-2.0
// What a paragraph holds besides plain runs outlives an edit of its text
// (docs/spec/docs-source-roundtrip.md, Inline content an edit keeps).
import { insertNoteRef } from '@gladoffice/docs-core/ai/note-ops'
import { rejectAllRevisions } from '@gladoffice/docs-core/editor/revisions'
import { describe, expect, it } from 'vitest'
import { after, editAndSave, run, saved } from './helpers/checked-save'

const p = (inner: string) => `<w:p>${inner}</w:p>`
const textOf = (xml: string) => xml.replace(/<[^>]*>/g, '')

const note = (id: number, attrs = '', mark = '') =>
  `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference${attrs} w:id="${id}"/>${mark}</w:r>`
const SYMBOL = '<w:sym w:font="Symbol" w:char="F02A"/>'

it('a custom footnote mark stays when its paragraph is edited, and takes no number', async () => {
  const custom = ' w:customMarkFollows="1"'
  const body = p(
    run('A') +
      note(2, custom, '<w:t>†</w:t>') +
      run('B') +
      note(3, custom, SYMBOL) +
      run('C') +
      note(4),
  )
  const { xml } = saved(
    await editAndSave(body, (editor) => {
      const marks = [...editor.view.dom.querySelectorAll('sup.doc-note-ref')]
      expect(marks.map((mark) => mark.textContent)).toEqual(['†', '*', '1'])
      insertNoteRef(editor, 'footnote', '9', after(editor, 'A'))
      const again = [...editor.view.dom.querySelectorAll('sup.doc-note-ref')]
      expect(again.map((mark) => mark.textContent)).toEqual(['1', '†', '*', '2'])
    }),
  )
  expect(xml).toMatch(/<w:footnoteReference w:customMarkFollows="1" w:id="2"\/><w:t>†<\/w:t>/)
  expect(xml).toContain(`<w:footnoteReference w:customMarkFollows="1" w:id="3"/>${SYMBOL}`)
  expect(xml).toContain('<w:footnoteReference w:id="4"/>')
})

it('a custom footnote mark is deleted text inside a tracked deletion only', async () => {
  const mark = note(2, ' w:customMarkFollows="1"', '<w:t>†</w:t>')
  const deleted = `<w:del w:id="5" w:author="Bob">${mark.replace(/w:t>/g, 'w:delText>')}</w:del>`
  const rejected = saved(
    await editAndSave(p(run('A') + deleted), (editor) => rejectAllRevisions(editor)),
  )
  expect(rejected.xml).toContain('<w:t>†</w:t>')
  expect(rejected.xml).not.toContain('w:delText')
  const struck = saved(
    await editAndSave(p(run('A') + mark + run('B')), (editor) => {
      editor.storage.trackChanges.enabled = true
      editor.commands.deleteRange({ from: after(editor, 'A'), to: after(editor, 'A') + 1 })
    }),
  )
  expect(struck.xml).toContain('<w:delText>†</w:delText>')
  expect(struck.xml).not.toContain('<w:t>†')
})

it('an index entry keeps its switches when its paragraph is edited', async () => {
  const code = ' XE "tide:spring" \\b \\i \\t "see moon" '
  const char = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
  const body = p(
    `${run('Lead')}${char('begin')}<w:r><w:instrText xml:space="preserve">${code}</w:instrText></w:r>${char('end')}`,
  )
  const { xml } = saved(
    await editAndSave(body, (editor) => {
      editor.commands.insertContentAt(after(editor, 'Lead'), '!')
    }),
  )
  expect(xml).toContain(`>${code}</w:instrText>`)
})

describe('inline custom XML', () => {
  const wrapped =
    '<w:customXml w:uri="urn:x" w:element="city"><w:customXmlPr><w:attr w:name="n" w:val="v"/></w:customXmlPr>' +
    `${run('Paris')}<w:customXml w:element="in">${run(' now')}</w:customXml></w:customXml>`

  it('its text reaches the editor and survives an edit of the paragraph', async () => {
    const { xml } = saved(
      await editAndSave(p(run('Lead ') + wrapped + run(' end')), (editor) => {
        expect(editor.state.doc.textContent).toBe('Lead Paris now end')
        editor.commands.insertContentAt(after(editor, 'Lead'), '!')
      }),
    )
    expect(textOf(xml)).toBe('Lead! Paris now end')
  })

  it('its text in a table cell survives an edit of the cell', async () => {
    const table =
      '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:tc>' +
      `<w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${p(run('Lead ') + wrapped)}</w:tc></w:tr></w:tbl>`
    const { xml } = saved(
      await editAndSave(table + p(run('x')), (editor) => {
        editor.commands.insertContentAt(after(editor, 'Lead'), '!')
      }),
    )
    expect(textOf(xml)).toBe('Lead! Paris nowx')
  })
})
