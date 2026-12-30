// SPDX-License-Identifier: Apache-2.0
// A save holds as many heights, hidden rows, merges, links and names as were made
// (docs/spec/editors/spreadsheet.md, Limits): each kind takes one pass over its part.
import { describe, expect, it } from 'vitest'
import { applyDefinedNamesState } from '../src/gateway/xlsx-defined-names'
import { applyRowVisibilityState } from '../src/gateway/xlsx-filter'
import { applyHyperlinkEdits } from '../src/gateway/xlsx-hyperlinks'
import { applyStructuralOps, type StructuralOp } from '../src/gateway/xlsx-structure'

const sheet = (rows: string, after = '') =>
  `<worksheet><sheetData>${rows}</sheetData>${after}</worksheet>`
const run = (xml: string, ...ops: StructuralOp[]) => applyStructuralOps(xml, ops, 'S')
const size = (start: number, end: number, points: number | null, fitted = false): StructuralOp => ({
  kind: 'set-row-size',
  start,
  end,
  size: points,
  ...(fitted ? { fitted } : {}),
})
const hide = (start: number, end: number, hidden = true): StructuralOp => ({
  kind: 'set-rows-hidden',
  start,
  end,
  hidden,
})
const merge = (
  row: number,
  column: number,
  kind: 'merge-cells' | 'unmerge-cells' = 'merge-cells',
) =>
  ({
    kind,
    range: { startRow: row, endRow: row, startColumn: column, endColumn: column + 1 },
  }) as const

describe('row attributes', () => {
  it('ops over the same rows apply in their order, and missing rows are made in place', () => {
    const xml = sheet(
      '<row r="2" ht="9" customHeight="1" spans="1:3"><c r="A2"/></row><row r="5"/>',
    )
    expect(run(xml, size(0, 3, 20), hide(1, 2), size(2, 2, 30.126), hide(2, 2, false))).toBe(
      sheet(
        '<row r="1" ht="20" customHeight="1"/>' +
          '<row r="2" spans="1:3" ht="20" customHeight="1" hidden="1"><c r="A2"/></row>' +
          '<row r="3" ht="30.13" customHeight="1"/>' +
          '<row r="4" ht="20" customHeight="1"/><row r="5"/>',
      ),
    )
  })

  it('a reset or a shown row leaves no empty row behind', () => {
    const xml = sheet('<row r="2" ht="9" customHeight="1" hidden="1"/>')
    expect(run(xml, size(0, 5, null), hide(0, 5, false))).toBe(sheet('<row r="2"/>'))
    expect(run('<worksheet><sheetData/></worksheet>', hide(0, 3, false))).toBe(
      '<worksheet><sheetData/></worksheet>',
    )
  })

  it('where zeroHeight hides the rows without an element, a shown or inserted one gets its own', () => {
    const zero = (rows: string) =>
      `<worksheet><sheetFormatPr defaultRowHeight="15" zeroHeight="1"/><sheetData>${rows}</sheetData></worksheet>`
    const xml = zero('<row r="1"/><row r="2"/>')
    expect(run(xml, hide(1, 3, false))).toBe(
      zero('<row r="1"/><row r="2"/><row r="3"/><row r="4"/>'),
    )
    expect(run(xml, hide(1, 3))).toBe(zero('<row r="1"/><row r="2" hidden="1"/>'))
    expect(run(xml, size(2, 2, 20))).toBe(
      zero('<row r="1"/><row r="2"/><row r="3" hidden="1" ht="20" customHeight="1"/>'),
    )
    expect(run(xml, { kind: 'insert-rows', index: 1, count: 1 })).toBe(
      zero('<row r="1"/><row r="2"/><row r="3"/>'),
    )
  })

  it('a fitted height has no customHeight, and a span past the grid ends with it', () => {
    expect(run(sheet(''), size(0, 0, 12, true))).toBe(sheet('<row r="1" ht="12"/>'))
    expect(run(sheet(''), hide(1_048_574, 2_000_000)).match(/<row /g)).toHaveLength(2)
  })

  it('another kind of operation between them keeps its place', () => {
    const inserted: StructuralOp = { kind: 'insert-rows', index: 0, count: 1 }
    expect(run(sheet(''), size(0, 0, 20), inserted, size(0, 0, 30))).toBe(
      sheet('<row r="1" ht="30" customHeight="1"/><row r="2" ht="20" customHeight="1"/>'),
    )
  })

  it('a filter hides and shows its data rows and leaves the rows around them', () => {
    const xml = sheet('<row r="1" hidden="1"/><row r="2" hidden="1"/><row r="5" hidden="1"/>')
    const state = {
      sheetName: 'S',
      filter: null,
      hiddenRows: [2, 0, 9],
      visibilityRange: { startRow: 0, endRow: 3, startColumn: 0, endColumn: 1 },
    }
    expect(applyRowVisibilityState(xml, state)).toBe(
      sheet('<row r="1" hidden="1"/><row r="2"/><row r="3" hidden="1"/><row r="5" hidden="1"/>'),
    )
  })
})

describe('merges', () => {
  it('a merge takes the place of those it touches, an unmerge removes them, the count follows', () => {
    const xml = sheet(
      '',
      '<mergeCells count="2"><mergeCell ref="A1:B1"/><mergeCell ref="A9:B9"/></mergeCells>',
    )
    expect(run(xml, merge(0, 1), merge(1, 0), merge(8, 0, 'unmerge-cells'))).toBe(
      sheet(
        '',
        '<mergeCells count="2"><mergeCell ref="B1:C1"/><mergeCell ref="A2:B2"/></mergeCells>',
      ),
    )
    expect(run(xml, merge(0, 0, 'unmerge-cells'), merge(8, 0, 'unmerge-cells'))).toBe(sheet(''))
    expect(run(sheet(''), merge(0, 0))).toContain('<mergeCells count="1"><mergeCell ref="A1:B1"/>')
  })
})

describe('thousands of changes', () => {
  const COUNT = 5_000
  const each = <T>(one: (index: number) => T) => Array.from({ length: COUNT }, (_, i) => one(i))
  const cells = sheet(
    each((i) => `<row r="${i + 1}"><c r="A${i + 1}"><v>${i}</v></c></row>`).join(''),
  )

  it('heights and merges', () => {
    const xml = run(cells, ...each((i) => size(i, i, 10 + (i % 7))), ...each((i) => merge(i, 0)))
    expect(xml.match(/ ht="/g)).toHaveLength(COUNT)
    expect(xml).toContain(`<mergeCells count="${COUNT}">`)
  })

  it('links and names', () => {
    const links = applyHyperlinkEdits(
      cells,
      null,
      each((row) => ({ row, column: 0, target: `https://e.com/${row}` })),
    )
    expect(new Set(links.worksheetXml.match(/r:id="rId\d+"/g)).size).toBe(COUNT)
    expect(links.relsXml!.match(/<Relationship /g)).toHaveLength(COUNT)
    const names = applyDefinedNamesState(
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets/></workbook>',
      { names: each((i) => ({ name: `n_${i}`, formula: `=S!A${i + 1}` })), preserveNames: [] },
    )
    expect(names.match(/<definedName /g)).toHaveLength(COUNT)
  })
})
