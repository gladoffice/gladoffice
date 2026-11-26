// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-word-fidelity.md, 9: a merged cell taller than its exact-height rows grows the
// group's last row only (Word's PDF of tdf128959)
import { afterEach, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { parseDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { blocksToPmDoc } from '@gladoffice/docs-core/editor/convert'

const editors: Editor[] = []
afterEach(() => editors.splice(0).forEach((e) => e.destroy()))

const cell = (vMerge: string, text = '') =>
  `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/>${vMerge}</w:tcPr><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`
const row = (rule: string, first: string) =>
  `<w:tr><w:trPr><w:trHeight w:hRule="${rule}" w:val="340"/></w:trPr>${first}${cell('')}</w:tr>`
const table = (rule: string) =>
  '<w:tbl><w:tblPr><w:tblW w:w="4000" w:type="dxa"/></w:tblPr>' +
  '<w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>' +
  row(rule, cell('<w:vMerge w:val="restart"/>', 'four lines of text')) +
  row(rule, cell('<w:vMerge/>')) +
  row(rule, cell('<w:vMerge/>')) +
  row(rule, cell('')) +
  '</w:tbl>'

async function rowsOf(bodyXml: string): Promise<HTMLTableRowElement[]> {
  const parsed = await parseDocx(await buildDocx({ bodyXml: '<w:p/>' + bodyXml }))
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  editors.push(editor)
  return Array.from(editor.view.dom.querySelectorAll('table.doc-table tr'))
}

it("the last exact row of a merged group takes the merged cell's extra height", async () => {
  const trs = await rowsOf(table('exact'))
  // rows 0-1 keep their exact height; row 2 closes the group: its cells' clip boxes hold
  // the 17 pt and the merged cell's overflow lands in it; row 3 is a plain exact row
  expect(trs.map((tr) => tr.style.height !== '')).toEqual([true, true, false, true])
  expect(trs[2].querySelector('.cell-clip')).not.toBeNull()
})

it('rows of a merged group that are not exact keep their declared height', async () => {
  const trs = await rowsOf(table('atLeast'))
  expect(trs.map((tr) => tr.style.height !== '')).toEqual([true, true, true, true])
})
