// SPDX-License-Identifier: Apache-2.0
// Table cells as other writers save them (docs/spec/pptx-mapping.md, Tables): a merged
// cell written self-closing, and spans larger than the grid.
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { createDocument, createTable, type TableElement } from '@gladoffice/artboard/model'
import { exportPptx, importPptx } from '../src/index'

const cell = (text: string, attrs = '') =>
  `<a:tc${attrs}><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" dirty="0"/>` +
  `<a:t>${text}</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>`

/** A 4-column table whose rows are `rows`, on an exported slide. */
async function deckWithRows(rows: string[]): Promise<Uint8Array> {
  const doc = createDocument({ width: 960, height: 540 })
  doc.pages[0]!.elements = [createTable({ rows: rows.length, cols: 4, width: 600, height: 200 })]
  const zip = await JSZip.loadAsync((await exportPptx(doc)).bytes)
  const path = 'ppt/slides/slide1.xml'
  const xml = (await zip.file(path)!.async('string')).replace(
    /<a:tr\b[\s\S]*<\/a:tr>/,
    rows.map((r) => `<a:tr h="370840">${r}</a:tr>`).join(''),
  )
  zip.file(path, xml)
  return zip.generateAsync({ type: 'uint8array' })
}

const texts = (t: TableElement) =>
  t.rows.map((row) => row.cells.map((c) => (c.merged ? '-' : c.text)))
const table = (doc: { pages: { elements: unknown[] }[] }) =>
  doc.pages[0]!.elements.find((e) => (e as TableElement).type === 'table') as TableElement

describe('table cells on import', () => {
  it('a self-closing merged cell does not shift later cells’ text on export', async () => {
    const bytes = await deckWithRows([
      cell('A', ' gridSpan="2"') + '<a:tc hMerge="1"/>' + cell('B') + cell('C'),
      cell('D') + cell('E') + cell('F') + cell('G'),
    ])
    const { doc } = await importPptx(bytes)
    expect(texts(table(doc))).toEqual([
      ['A', '-', 'B', 'C'],
      ['D', 'E', 'F', 'G'],
    ])
    const back = (await importPptx((await exportPptx(doc)).bytes)).doc
    expect(texts(table(back))).toEqual([
      ['A', '-', 'B', 'C'],
      ['D', 'E', 'F', 'G'],
    ])
  })

  it('spans larger than the grid are clamped to it', { timeout: 10_000 }, async () => {
    const bytes = await deckWithRows([
      cell('A', ' rowSpan="2000000000" gridSpan="2000000000"') +
        '<a:tc hMerge="1"/><a:tc hMerge="1"/><a:tc hMerge="1"/>',
      '<a:tc vMerge="1"/>'.repeat(4),
    ])
    const { doc } = await importPptx(bytes)
    const t = table(doc)
    expect(t.rows[0]!.cells[0]).toMatchObject({ colSpan: 4, rowSpan: 2 })
    expect(texts(t)).toEqual([
      ['A', '-', '-', '-'],
      ['-', '-', '-', '-'],
    ])
  })
})
