// SPDX-License-Identifier: Apache-2.0
// Places of src/gateway/xlsx-structure.ts where ours runs instead of upstream's (UPSTREAM.md) and
// no other test tells the two apart.
import { expect, it } from 'vitest'

import {
  applyStructuralOps,
  listTableColumns,
  materializeSharedFormulaGroups,
  shiftCellArea,
  shiftOleObjectAnchors,
  translateSharedFormula,
} from '../src/gateway/xlsx-structure'

it('a form control follows the cells only when it is set to move with them', () => {
  const control = (moves: string) =>
    `<controls><control><controlPr><anchor${moves}><from><xdr:col>1</xdr:col><xdr:row>4</xdr:row></from>` +
    '<to><xdr:col>2</xdr:col><xdr:row>5</xdr:row></to></anchor></controlPr></control></controls>'
  const ops = [{ kind: 'insert-rows', index: 0, count: 2 }] as const
  const moved = shiftOleObjectAnchors(control(' moveWithCells="1"'), ops)
  expect(moved).toContain('<xdr:row>6</xdr:row>')
  expect(moved).toContain('<xdr:row>7</xdr:row>')
  expect(shiftOleObjectAnchors(control(''), ops)).toBe(control(''))
})

it('an area goes with a dragged block that holds all of it, else it stays', () => {
  const area = { startRow: 1, endRow: 2, startColumn: 1, endColumn: 2 }
  const drag = (endRow: number) =>
    ({
      kind: 'move-range',
      from: { startRow: 0, endRow, startColumn: 0, endColumn: 3 },
      to: { startRow: 10, endRow: 10 + endRow, startColumn: 0, endColumn: 3 },
    }) as const
  expect(shiftCellArea(area, [drag(4)])).toEqual({ ...area, startRow: 11, endRow: 12 })
  expect(shiftCellArea(area, [drag(1)])).toEqual(area)
})

it('a shared formula reads the same sheets of a 3-D span in its next cell', () => {
  expect(translateSharedFormula('SUM(First:Last!A1)', 1, 0)).toBe('SUM(First:Last!A2)')
})

it('numeric character references of a table column are read', () => {
  expect(listTableColumns('<tableColumn id="1" name="Caf&#233;"/>')[0]?.name).toBe('Café')
})

it('a carriage return in a formula that is written out stays a reference', () => {
  const xml =
    '<sheetData><row r="1"><c r="A1"><f t="shared" ref="A1:A2" si="0">B1&amp;"x&#13;"</f></c></row>' +
    '<row r="2"><c r="A2"><f t="shared" si="0"/></c></row></sheetData>'
  const written = materializeSharedFormulaGroups(
    xml,
    () => true,
    () => false,
    'throw',
  )
  expect(written).toContain('B2&amp;"x&#13;"')
})

it('the rows a filter hid are shown when its header row is deleted', () => {
  const xml =
    '<worksheet><sheetData><row r="1"><c r="A1"/></row><row r="2" hidden="1"><c r="A2"/></row>' +
    '<row r="3"><c r="A3"/></row></sheetData><autoFilter ref="A1:A3"><filterColumn colId="0">' +
    '<filters><filter val="x"/></filters></filterColumn></autoFilter></worksheet>'
  const saved = applyStructuralOps(xml, [{ kind: 'remove-rows', index: 0, count: 1 }], 'Data')
  expect(saved).toContain('<c r="A1"/>')
  expect(saved).not.toContain('hidden')
})

it('an outline level set in one pass with a row height is counted for the sheet', () => {
  const xml =
    '<worksheet><sheetFormatPr defaultRowHeight="15"/><sheetData><row r="1"/></sheetData></worksheet>'
  const ops = [
    { kind: 'set-row-size', start: 0, end: 0, size: 30 },
    { kind: 'set-rows-outline', start: 0, end: 0, level: 2 },
  ] as const
  expect(applyStructuralOps(xml, ops, 'Data')).toContain('outlineLevelRow="2"')
})
