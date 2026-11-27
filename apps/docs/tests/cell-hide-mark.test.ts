// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-word-fidelity.md, 9: in a w:hideMark cell the end-of-cell mark does not size
// the row (3401.0overseasarrivals: empty spacer rows and rule rows a few points tall in Word)
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { DOMSerializer } from '@tiptap/pm/model'
import { parseDocx, type TableModel } from '@gladoffice/docx-engine'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { blocksToPmDoc } from '@gladoffice/docs-core/editor/convert'
import { renderTableSpec } from '@gladoffice/docs-core/editor/protected-render'

const editors: Editor[] = []
afterEach(() => editors.splice(0).forEach((e) => e.destroy()))

const cell = (hide: boolean, paras: string) =>
  `<w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/>${hide ? '<w:hideMark/>' : ''}</w:tcPr>${paras}</w:tc>`
const exact = '<w:pPr><w:spacing w:line="280" w:lineRule="exact"/></w:pPr>'
const table = (...cells: string[]) =>
  '<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/></w:tblPr><w:tblGrid>' +
  cells.map(() => '<w:gridCol w:w="3000"/>').join('') +
  `</w:tblGrid><w:tr>${cells.join('')}</w:tr></w:tbl>`

async function parsedTable(bodyXml: string): Promise<{ model: TableModel; cells: HTMLElement[] }> {
  const parsed = await parseDocx(await buildDocx({ bodyXml: '<w:p/>' + bodyXml }))
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  editors.push(editor)
  const block = parsed.blocks.find((b) => b.type === 'table') as { table: TableModel }
  return {
    model: block.table,
    cells: Array.from(editor.view.dom.querySelectorAll<HTMLElement>('table.doc-table td')),
  }
}

it('hideMark is read from the cell properties', async () => {
  const { model } = await parsedTable(table(cell(true, '<w:p/>'), cell(false, '<w:p/>')))
  expect(model.rows[0][0].hideMark).toBe(true)
  expect(model.rows[0][1].hideMark).toBeUndefined()
})

it('the last empty paragraph of a hideMark cell has no line height', async () => {
  const { model, cells } = await parsedTable(
    table(cell(true, `<w:p>${exact}<w:r><w:t>A</w:t></w:r></w:p><w:p>${exact}</w:p>`)),
  )
  const paras = cells[0].querySelectorAll<HTMLElement>(':scope > p, :scope > * > p')
  expect(paras[paras.length - 1].style.lineHeight).toBe('0')
  // a rule alone there sits like a leading rule (styles.css .doc-mark-hidden)
  expect(paras[paras.length - 1].classList.contains('doc-mark-hidden')).toBe(true)
  expect(paras[0].classList.contains('doc-mark-hidden')).toBe(false)
  const css = readFileSync(join(__dirname, '../src/renderer/styles.css'), 'utf8')
  expect(css).toMatch(/\.doc-mark-hidden > \.doc-inline-rule \{\s*padding-top: 5\.5pt;/)
  // read-only (nested) tables draw the same rule
  const dom = DOMSerializer.renderSpec(document, renderTableSpec(model, true) as never)
  const blocks = (dom.dom as HTMLElement).querySelectorAll<HTMLElement>('td > div')
  expect(blocks[blocks.length - 1].style.lineHeight).toBe('0')
})

it('a hideMark cell paragraph with text keeps its line height', async () => {
  const { cells } = await parsedTable(
    table(cell(true, `<w:p>${exact}<w:r><w:t>Text</w:t></w:r></w:p>`)),
  )
  const p = cells[0].querySelector<HTMLElement>('p')!
  expect(p.style.lineHeight).not.toBe('0')
})

it('a cell without hideMark keeps its empty line', async () => {
  const { cells } = await parsedTable(table(cell(false, `<w:p>${exact}</w:p>`)))
  const p = cells[0].querySelector<HTMLElement>('p')!
  expect(p.style.lineHeight).not.toBe('0')
})
