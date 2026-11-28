// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-word-fidelity.md, 9: Word wraps a w:noWrap cell of a fixed-layout table at its
// column (technical_dictionary_es_client_outcomes_22-23_fr); an autofit table keeps the line
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { parseDocx, type TableModel } from '@gladoffice/docx-engine'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { blocksToPmDoc, expandAutofitColWidths } from '@gladoffice/docs-core/editor/convert'

const editors: Editor[] = []
afterEach(() => editors.splice(0).forEach((e) => e.destroy()))

const table = (layout: string) =>
  `<w:tbl><w:tblPr><w:tblW w:w="4000" w:type="dxa"/>${layout}</w:tblPr>` +
  '<w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/>' +
  '<w:noWrap/></w:tcPr><w:p><w:r><w:t>A long definition</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'

async function tables(
  bodyXml: string,
  edit?: (model: TableModel) => void,
): Promise<HTMLTableElement[]> {
  const parsed = await parseDocx(await buildDocx({ bodyXml: '<w:p/>' + bodyXml }))
  for (const b of parsed.blocks) if (b.type === 'table') edit?.((b as { table: TableModel }).table)
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  editors.push(editor)
  return Array.from(editor.view.dom.querySelectorAll('table.doc-table'))
}

it('a noWrap cell of a fixed-layout table wraps at its column', async () => {
  const [fixed, auto] = await tables(table('<w:tblLayout w:type="fixed"/>') + '<w:p/>' + table(''))
  expect(fixed.dataset.fixedLayout).toBe('1')
  expect(auto.dataset.fixedLayout).toBeUndefined()
  // the cell keeps its noWrap (dialog, save); the fixed table's rule lets it wrap
  expect(fixed.querySelector('td')!.style.whiteSpace).toBe('nowrap')
  const css = readFileSync(join(__dirname, '../src/renderer/styles-tables.css'), 'utf8')
  expect(css).toMatch(
    /\.doc-table\[data-fixed-layout\] > tbody > tr > :is\(td, th\) \{\s*white-space: inherit !important;/,
  )
})

it('a noWrap cell of an autofit table keeps its text on one line', async () => {
  const [auto] = await tables(table(''))
  expect(auto.dataset.fixedLayout).toBeUndefined()
  expect(auto.querySelector('td')!.style.whiteSpace).toBe('nowrap')
})

// half an em per character: 10 pt (13.3 px) text is 6.67 px a character
const metrics = {
  measure: (text: string, style: { fontSizePx: number }) => text.length * style.fontSizePx * 0.5,
  metrics: () => ({ ascent: 0, descent: 0, lineHeight: 0 }),
}
const noWrapModel = (text: string): TableModel => ({
  rows: [
    [
      { paras: [text], richParas: [{ runs: [{ text }] }], noWrap: true },
      { paras: ['x'], richParas: [{ runs: [{ text: 'x' }] }] },
    ],
  ],
  colWidthsTwips: [1000, 4000],
  autoLayout: true,
  layoutGrid: true,
})

it('a noWrap line narrower than the page stays on one line', () => {
  // 'one two three' at the 12 pt measuring default: 13 x 8 px = 1560 twips, wider than its
  // 1000-twip column but well inside the page (media-expenditure-by-campaign)
  const out = expandAutofitColWidths(noWrapModel('one two three'), 9638, 9638, metrics, false)
  expect(out.rows[0][0].noWrapSpill).toBeUndefined()
})

it('a noWrap line wider than the page wraps', async () => {
  const long = 'A long definition that runs well past the edge of the paper. '.repeat(4)
  const out = expandAutofitColWidths(noWrapModel(long), 9638, 9638, metrics, false)
  expect(out.rows[0][0].noWrapSpill).toBe(true)
  // the cell keeps its noWrap (dialog, save) but draws wrapped
  const [auto] = await tables(table(''), (m) => {
    m.rows[0][0].noWrapSpill = true
  })
  expect(auto.querySelector('td')!.style.whiteSpace).toBe('')
})
