// SPDX-License-Identifier: Apache-2.0
/** What a table shows from its style is drawn and never saved as the table's own. */
import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { addRowAfter } from '@tiptap/pm/tables'
import { parseDocx } from '@gladoffice/docx-engine'
import { describe, expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'

;(globalThis as { CSS?: unknown }).CSS ??= { escape: (s: string) => s }

const line = (side: string) => `<w:${side} w:val="single" w:sz="8" w:space="0" w:color="00AA00"/>`
const STYLE =
  '<w:style w:type="table" w:styleId="Banded"><w:name w:val="Banded"/>' +
  `<w:tblPr><w:tblBorders>${line('top')}${line('insideH')}</w:tblBorders></w:tblPr>` +
  '<w:tblStylePr w:type="firstRow"><w:tcPr>' +
  `<w:tcBorders>${line('bottom')}</w:tcBorders><w:shd w:val="clear" w:fill="156082"/>` +
  '</w:tcPr></w:tblStylePr></w:style>'
const cell = (text: string) =>
  `<w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr><w:p>${text}</w:p></w:tc>`
const run = (text: string) => `<w:r><w:t>${text}</w:t></w:r>`
const table = (rows: string[]) =>
  '<w:tbl><w:tblPr><w:tblStyle w:val="Banded"/><w:tblLook w:val="0020" w:firstRow="1"/></w:tblPr>' +
  '<w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid>' +
  `${rows.map((r) => `<w:tr>${cell(r)}</w:tr>`).join('')}</w:tbl>`

async function open(rows: string[]) {
  const parsed = await parseDocx(await buildDocx({ bodyXml: table(rows), extraStylesXml: STYLE }))
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  return { editor, parsed }
}

function addRow(editor: Editor) {
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    if (node.isText && at < 0) at = pos
  })
  editor.view.dispatch(
    editor.state.tr.setSelection(TextSelection.near(editor.state.doc.resolve(at))),
  )
  addRowAfter(editor.state, editor.view.dispatch)
}

function savedTable(editor: Editor, parsed: Awaited<ReturnType<typeof parseDocx>>): string {
  const plan = pmDocToSavePlan(editor.state.doc.toJSON() as PmNode, parsed.blocks)
  return plan.saveBlocks.map((b) => ('xml' in b ? b.xml : '')).find((x) => x.includes('<w:tbl>'))!
}

describe('the look a table has from its style', () => {
  it('is drawn on the cells', async () => {
    const { editor } = await open([run('head'), run('body')])
    const first = editor.view.dom.querySelector('table.doc-table td, table.doc-table th')!
    expect((first as HTMLElement).style.backgroundColor).toBe('rgb(21, 96, 130)')
    expect(first.getAttribute('style')).toMatch(/border-bottom:[^;]*(?:#00AA00|rgb\(0, 170, 0\))/i)
    editor.destroy()
  })

  it('is not written when the table is rebuilt', async () => {
    const { editor, parsed } = await open([run('head'), run('body')])
    addRow(editor)
    const xml = savedTable(editor, parsed)
    expect(xml.match(/<w:tr[ >]/g)).toHaveLength(3)
    expect(xml).toContain('<w:tblStyle w:val="Banded"/>')
    expect(xml).not.toMatch(/<w:shd|<w:tcBorders|<w:tblBorders/)
    editor.destroy()
  })

  it('leaves a comment that ends in another cell paragraph whole', async () => {
    const comment =
      `<w:commentRangeStart w:id="7"/>${run('one')}</w:p><w:p>${run('two')}` +
      '<w:commentRangeEnd w:id="7"/><w:r><w:commentReference w:id="7"/></w:r>'
    const { editor, parsed } = await open([run('head'), comment])
    addRow(editor)
    const xml = savedTable(editor, parsed)
    for (const mark of ['commentRangeStart', 'commentRangeEnd', 'commentReference'])
      expect(xml.split(`<w:${mark} w:id="7"/>`)).toHaveLength(2)
    editor.destroy()
  })
})
