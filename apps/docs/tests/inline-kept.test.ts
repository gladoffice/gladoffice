// SPDX-License-Identifier: Apache-2.0
// What a paragraph holds besides plain runs outlives an edit of its text
// (docs/spec/docs-source-roundtrip.md, Inline content an edit keeps).
import { describe, expect, it } from 'vitest'
import { after, editAndSave, run, saved } from './helpers/checked-save'

const p = (inner: string) => `<w:p>${inner}</w:p>`
const textOf = (xml: string) => xml.replace(/<[^>]*>/g, '')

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
