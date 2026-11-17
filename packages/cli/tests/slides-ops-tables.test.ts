// SPDX-License-Identifier: Apache-2.0
// The slides table ops through `slides apply`, read back from the saved deck
// (docs/testing/coverage/ai-design.json, slides-op.*). Slide 3 of the business deck holds a
// 3x3 table (Region | Q3 | YoY).
import { describe, expect, it } from 'vitest'
import type { TableElement } from '@gladoffice/pptx-engine'
import { applyOk, applyOps, businessDeck, model, named, part } from './slides-ops-helpers'

const T = 60_000
const target = { slide: 3, el: 'e_3' }
async function table(file: string): Promise<TableElement> {
  return named((await model(file)).slides[3]!.elements, 'Table 2') as TableElement
}
const cellText = (t: TableElement, r: number, c: number) =>
  t.rows[r]![c]!.text?.paragraphs.map((p) => p.runs.map((x) => x.text).join('')).join('\n') ?? ''

describe('slides table ops', () => {
  it(
    'setTableCell replaces one cell and keeps the cell formatting of plain runs',
    async () => {
      const { file } = businessDeck()
      const before = await table(file)
      const size = before.rows[1]![1]!.text!.paragraphs[0]!.runs[0]!.fontSize
      await applyOk(file, [
        {
          op: 'setTableCell',
          target,
          row: 1,
          col: 1,
          paragraphs: [{ runs: [{ text: '$13.0M' }] }],
        },
        {
          op: 'setTableCell',
          target,
          row: 0,
          col: 0,
          paragraphs: [{ runs: [{ text: 'Area', bold: true, color: '#C00000' }], align: 'center' }],
        },
      ])
      const t = await table(file)
      expect(cellText(t, 1, 1)).toBe('$13.0M')
      expect(t.rows[1]![1]!.text!.paragraphs[0]!.runs[0]!.fontSize).toBe(size)
      expect(cellText(t, 0, 0)).toBe('Area')
      expect(t.rows[0]![0]!.text!.paragraphs[0]).toMatchObject({ align: 'center' })
      expect(t.rows[0]![0]!.text!.paragraphs[0]!.runs[0]).toMatchObject({
        bold: true,
        color: '#C00000',
      })
      expect(cellText(t, 2, 0)).toBe('EMEA')
      const outside = await applyOps(file, [
        { op: 'setTableCell', target, row: 9, col: 0, paragraphs: [{ runs: [{ text: 'x' }] }] },
      ])
      expect(outside.code).not.toBe(0)
    },
    T,
  )

  it(
    'tableStructure inserts and deletes rows and columns',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [
        { op: 'tableStructure', target, kind: 'insert-row', index: 1 },
        { op: 'tableStructure', target, kind: 'insert-col', index: 0, before: true },
      ])
      let t = await table(file)
      expect(t.rows).toHaveLength(4)
      expect(t.colWidths).toHaveLength(4)
      expect(cellText(t, 0, 1)).toBe('Region')
      expect(cellText(t, 1, 1)).toBe('NA')
      expect(cellText(t, 2, 1)).toBe('')
      expect(cellText(t, 3, 1)).toBe('EMEA')
      await applyOk(file, [
        { op: 'tableStructure', target, kind: 'delete-row', index: 0 },
        { op: 'tableStructure', target, kind: 'delete-col', index: 0 },
      ])
      t = await table(file)
      expect(t.rows).toHaveLength(3)
      expect(t.colWidths).toHaveLength(3)
      expect(cellText(t, 0, 0)).toBe('NA')
    },
    T,
  )

  it(
    'tableMerge merges right and down and splits again',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [{ op: 'tableMerge', target, kind: 'merge-right', row: 0, col: 1 }])
      let t = await table(file)
      expect(t.rows[0]![1]!.gridSpan).toBe(2)
      expect(t.rows[0]![2]!.merged).toBe(true)
      await applyOk(file, [{ op: 'tableMerge', target, kind: 'merge-down', row: 1, col: 0 }])
      t = await table(file)
      expect(t.rows[1]![0]!.rowSpan).toBe(2)
      expect(t.rows[2]![0]!.merged).toBe(true)
      expect(await part(file, 'ppt/slides/slide4.xml')).toMatch(/gridSpan="2"[\s\S]*rowSpan="2"/)
      // surgery on a merged table is refused
      const refused = await applyOps(file, [
        { op: 'tableStructure', target, kind: 'delete-row', index: 1 },
      ])
      expect(refused.code).not.toBe(0)
      await applyOk(file, [
        { op: 'tableMerge', target, kind: 'split', row: 0, col: 1 },
        { op: 'tableMerge', target, kind: 'split', row: 1, col: 0 },
      ])
      t = await table(file)
      for (const row of t.rows)
        for (const cell of row) {
          expect(cell.gridSpan ?? 1).toBe(1)
          expect(cell.rowSpan ?? 1).toBe(1)
          expect(cell.merged ?? false).toBe(false)
        }
    },
    T,
  )

  it(
    'setTableColWidth and setTableRowHeight resize one column and one row',
    async () => {
      const { file } = businessDeck()
      const before = await table(file)
      await applyOk(file, [
        { op: 'setTableColWidth', target, col: 0, wEmu: 2743200 },
        { op: 'setTableRowHeight', target, row: 0, hEmu: 914400 },
      ])
      const t = await table(file)
      expect(t.colWidths[0]).toBe(2743200)
      expect(t.colWidths.slice(1)).toEqual(before.colWidths.slice(1))
      expect(t.rowHeights[0]).toBe(914400)
      expect(t.rowHeights.slice(1)).toEqual(before.rowHeights.slice(1))
    },
    T,
  )

  it(
    'setTableCellAnchor sets the vertical alignment of one cell',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [
        { op: 'setTableCellAnchor', target, row: 0, col: 1, anchor: 'middle' },
        { op: 'setTableCellAnchor', target, row: 2, col: 2, anchor: 'bottom' },
      ])
      const xml = await part(file, 'ppt/slides/slide4.xml')
      const cells = [...xml.matchAll(/<a:tc\b[\s\S]*?<\/a:tc>/g)].map((m) => m[0])
      expect(cells).toHaveLength(9)
      expect(cells[1]).toMatch(/<a:tcPr[^>]*\banchor="ctr"/)
      expect(cells[8]).toMatch(/<a:tcPr[^>]*\banchor="b"/)
      expect(cells[0]).not.toMatch(/<a:tcPr[^>]*\banchor=/)
    },
    T,
  )
})
