// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-word-fidelity.md, 9: Word wraps a w:noWrap cell of a fixed-layout table at its
// column (technical_dictionary_es_client_outcomes_22-23_fr); an autofit table keeps the line
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { parseDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { blocksToPmDoc } from '@gladoffice/docs-core/editor/convert'

const editors: Editor[] = []
afterEach(() => editors.splice(0).forEach((e) => e.destroy()))

const table = (layout: string) =>
  `<w:tbl><w:tblPr><w:tblW w:w="4000" w:type="dxa"/>${layout}</w:tblPr>` +
  '<w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/>' +
  '<w:noWrap/></w:tcPr><w:p><w:r><w:t>A long definition</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'

async function tables(bodyXml: string): Promise<HTMLTableElement[]> {
  const parsed = await parseDocx(await buildDocx({ bodyXml: '<w:p/>' + bodyXml }))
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
