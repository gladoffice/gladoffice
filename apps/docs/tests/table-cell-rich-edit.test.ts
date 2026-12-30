// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { parseDocx } from '@gladoffice/docx-engine'
import { describe, expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'

import { open, p } from './helpers/cell-file'
// A real edit inside a table cell used to go through the plain-text cell patch:
// every run collapsed onto the first run's rPr and hyperlinks lost their
// w:hyperlink wrapper. The rich per-paragraph patch must keep both.
const TABLE =
  '<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/></w:tblPr>' +
  '<w:tblGrid><w:gridCol w:w="4000"/><w:gridCol w:w="4000"/></w:tblGrid>' +
  '<w:tr>' +
  '<w:tc><w:p><w:r><w:t xml:space="preserve">contact </w:t></w:r>' +
  '<w:hyperlink r:id="rId9"><w:r><w:rPr><w:rStyle w:val="Hyperlink"/></w:rPr><w:t>mail us</w:t></w:r></w:hyperlink>' +
  '<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve"> now</w:t></w:r></w:p>' +
  '<w:p><w:r><w:rPr><w:i/></w:rPr><w:t>second para</w:t></w:r></w:p></w:tc>' +
  '<w:tc><w:p><w:r><w:t>other cell</w:t></w:r></w:p></w:tc>' +
  '</w:tr>' +
  '</w:tbl>'

const RELS =
  '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="mailto:team@example.com" TargetMode="External"/>'

async function openDoc() {
  const source = await buildDocx({ bodyXml: TABLE, extraRels: RELS })
  const parsed = await parseDocx(source)
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  return { editor, parsed }
}

describe('rich table cell edits', () => {
  it('changing a cell equation from x squared to x subscript two survives saving', async () => {
    const { editedInlineEquationAttrs, latexParserReady } =
      await import('@gladoffice/docs-core/editor/equation')
    await latexParserReady
    const math =
      '<m:oMath><m:sSup><m:e><m:r><m:t>x</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup></m:oMath>'
    const { editor, at, save } = await open(p(math))
    const pos = at('docInlineMath')[0]!
    const attrs = editedInlineEquationAttrs(editor.state.doc.nodeAt(pos)!.attrs, 'x_2')
    editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, attrs))
    const { cell } = await save()
    expect(cell).toContain('<m:sSub>')
    expect(cell).not.toContain('<m:sSup>')
    editor.destroy()
  })

  it('replacing the middle of three adjacent equations keeps both subscripts', async () => {
    const sup =
      '<m:oMath><m:sSup><m:e><m:r><m:t>x</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup></m:oMath>'
    const sub = sup.replaceAll('Sup', 'Sub').replaceAll('sup', 'sub')
    const { editor, at, save } = await open(p(sup + sup + sub))
    const [, middle, last] = at('docInlineMath')
    editor.view.dispatch(
      editor.state.tr.replaceWith(middle!, last!, editor.state.doc.nodeAt(last!)!),
    )
    expect((await save()).cell.match(/<m:sS(?:up|ub)>/g)).toEqual([
      '<m:sSup>',
      '<m:sSub>',
      '<m:sSub>',
    ])
    editor.destroy()
  })

  it('keeps hyperlink and per-run formatting when the cell text is edited', async () => {
    const { editor, parsed } = await openDoc()
    let at = -1
    editor.state.doc.descendants((node, pos) => {
      if (node.isText && node.text === 'contact ') at = pos + 'contact'.length
    })
    expect(at).toBeGreaterThan(-1)
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at)).insertText('X', at),
    )
    const plan = pmDocToSavePlan(editor.state.doc.toJSON() as PmNode, parsed.blocks)
    expect(plan.changedCount).toBe(1)
    const xml = plan.saveBlocks
      .map((b) => (b as { xml?: string }).xml ?? '')
      .find((x) => x.includes('w:tbl'))
    expect(xml).toBeTruthy()
    expect(xml).toContain('contactX ')
    // hyperlink wrapper + relationship id survive
    expect(xml).toContain('<w:hyperlink r:id="rId9">')
    expect(xml).toContain('>mail us</w:t>')
    // per-run formatting of the sibling run survives
    expect(xml).toMatch(/<w:b\/>[\s\S]{0,40}<w:t xml:space="preserve"> now<\/w:t>/)
    // untouched second paragraph and neighbor cell keep original bytes
    expect(xml).toContain('<w:p><w:r><w:rPr><w:i/></w:rPr><w:t>second para</w:t></w:r></w:p>')
    expect(xml).toContain('<w:t>other cell</w:t>')
  })
})
