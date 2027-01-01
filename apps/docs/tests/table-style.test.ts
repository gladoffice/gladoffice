// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { rejectAllRevisions } from '@gladoffice/docs-core/editor/revisions'
import { setTableLookOption } from '@gladoffice/docs-core/editor/table-properties'
import { editAndSave } from './helpers/checked-save'
import { Editor } from '@tiptap/core'
import { parseDocx, saveDocx } from '@gladoffice/docx-engine'
import { describe, expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { docStyleCss } from '../src/renderer/doc-style-css'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'

;(globalThis as { CSS?: unknown }).CSS ??= { escape: (s: string) => s }

const STYLE =
  '<w:style w:type="table" w:styleId="GridBlue"><w:name w:val="Grid Blue"/>' +
  '<w:tblStylePr w:type="firstRow"><w:rPr><w:b/></w:rPr>' +
  '<w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="4472C4"/></w:tcPr></w:tblStylePr>' +
  '</w:style>'

const TABLE =
  '<w:tbl><w:tblPr><w:tblStyle w:val="GridBlue"/><w:tblLook w:firstRow="1"/></w:tblPr>' +
  '<w:tr><w:tc><w:p><w:r><w:t>Header</w:t></w:r></w:p></w:tc></w:tr>' +
  '<w:tr><w:tc><w:p><w:r><w:t>Body</w:t></w:r></w:p></w:tc></w:tr>' +
  '</w:tbl>'

describe('table styles in the editor', () => {
  it('rejecting a table style restores the cell fill', async () => {
    const change = '<w:tblPrChange w:id="1" w:author="Ann"><w:tblPr/></w:tblPrChange>'
    const bodyXml = TABLE.replace('</w:tblPr>', change + '</w:tblPr>')
    await editAndSave({ bodyXml, extraStylesXml: STYLE }, (editor, parsed) => {
      editor.storage.listNumbering.styles = parsed.styles
      const fill = () => editor.view.dom.querySelector<HTMLElement>('th, td')!.style.backgroundColor
      expect(fill()).toBe('rgb(68, 114, 196)')
      rejectAllRevisions(editor)
      expect(fill()).toBe('')
    })
  })

  it('the page shows no header row and no bands of a style where the table has them off', async () => {
    const band =
      '<w:tblStylePr w:type="band1Horz"><w:tcPr><w:shd w:val="clear" w:fill="D9E2F3"/></w:tcPr></w:tblStylePr></w:style>'
    const extraStylesXml = STYLE.replace('</w:style>', band)
    await editAndSave({ bodyXml: TABLE, extraStylesXml }, (editor, parsed) => {
      editor.storage.listNumbering.styles = parsed.styles
      const css = docStyleCss(parsed)
      expect(css).not.toContain('#D9E2F3')
      expect(css).toContain(
        'table[data-tbl-style="GridBlue"]:where(:not([data-no-header-row])) tr:first-child td',
      )
      const isMarked = () => editor.view.dom.querySelector('table')!.matches('[data-no-header-row]')
      expect(isMarked()).toBe(false)
      editor.commands.setTextSelection(4)
      setTableLookOption('firstRow', false)(editor.state, editor.view.dispatch)
      expect(isMarked()).toBe(true)
    })
  })

  it('renders style-derived header fill and stays byte-identical untouched', async () => {
    const source = await buildDocx({ bodyXml: TABLE, extraStylesXml: STYLE })
    const parsed = await parseDocx(source)
    // the style's fill is not the cell's own, which a save would write
    const cell = parsed.blocks[0].table!.rows[0][0]
    expect([cell.fill, cell.styleFill]).toEqual([undefined, '4472C4'])

    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: blocksToPmDoc(parsed.blocks) as never,
    })
    const headerCell = editor.view.dom.querySelector('table.doc-table th, table.doc-table td')
    expect((headerCell as HTMLElement | null)?.style.background).toContain('rgb(68, 114, 196)')

    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    expect(plan.changedCount).toBe(0)
    expect(await saveDocx(parsed, plan.saveBlocks)).toEqual(source)
    editor.destroy()
  })

  it('whole-table rPr/pPr (sz, jc, spacing) reach cell text via docStyleCss (LO calendar family)', async () => {
    // Calendar2-shaped style: whole-table 14pt centered text against 32pt docDefaults
    const style =
      '<w:style w:type="table" w:styleId="Calendar2"><w:name w:val="Calendar 2"/>' +
      '<w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr>' +
      '<w:rPr><w:sz w:val="28"/></w:rPr>' +
      '<w:tblStylePr w:type="firstRow"><w:rPr><w:sz w:val="32"/><w:color w:val="5B9BD5"/></w:rPr></w:tblStylePr>' +
      '</w:style>'
    const table =
      '<w:tbl><w:tblPr><w:tblStyle w:val="Calendar2"/><w:tblLook w:firstRow="1"/></w:tblPr>' +
      '<w:tr><w:tc><w:p><w:r><w:t>Mon</w:t></w:r></w:p></w:tc></w:tr>' +
      '<w:tr><w:tc><w:p><w:r><w:t>1</w:t></w:r></w:p></w:tc></w:tr>' +
      '</w:tbl>'
    const parsed = await parseDocx(await buildDocx({ bodyXml: table, extraStylesXml: style }))
    const display = parsed.styles.get('Calendar2')!.tableDisplay!
    expect(display.wholeTable?.sizeHalfPoints).toBe(28)
    expect(display.paraJc).toBe('center')
    expect(display.firstRow?.sizeHalfPoints).toBe(32)

    const css = docStyleCss(parsed as never)
    const sel = '.doc-page table[data-tbl-style="Calendar2"]'
    expect(css).toContain(`${sel} td, ${sel} th { font-size:14pt }`)
    expect(css).toMatch(/tr:first-child td[^{]*\{[^}]*font-size:16pt/)
    expect(css).toContain(`${sel} td, ${sel} th { text-align:center }`)
    expect(css).toMatch(/td p[^{]*\{[^}]*margin-bottom:0/)
  })
})
