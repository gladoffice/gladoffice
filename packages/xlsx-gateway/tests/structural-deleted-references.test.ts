// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'

import {
  applyStructuralOps,
  shiftChartReferences,
  shiftCrossSheetFormulas,
  shiftDefinedNames,
  type StructuralOp,
} from '../src/gateway/xlsx-structure'

const SHEET = 'Data'
const removeRows = (row: number, count = 1): StructuralOp[] => [
  { kind: 'remove-rows', index: row - 1, count },
]
const insertColumn: StructuralOp[] = [{ kind: 'insert-cols', index: 0, count: 1 }]
const insertRow: StructuralOp[] = [{ kind: 'insert-rows', index: 0, count: 1 }]

const sheet = (rows: string, after = '', before = '') =>
  '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
  'xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" ' +
  'xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main">' +
  `${before}<sheetData>${rows}</sheetData>${after}</worksheet>`
const rule = (sqref: string, formula: string) =>
  `<conditionalFormatting sqref="${sqref}"><cfRule type="expression" priority="1"><formula>${formula}</formula></cfRule></conditionalFormatting>`

describe('references whose cells are deleted', () => {
  it('a reference whose cells are deleted becomes #REF! in every formula of the package', () => {
    const xml = applyStructuralOps(
      sheet(
        '<row r="1"><c r="A1"><f>A3+SUM(A3:B4)+A9+Data!A3</f></c></row>',
        rule('A6:A8', 'A6&gt;$B$3') +
          '<dataValidations count="1"><dataValidation type="list" sqref="C6"><formula1>$A$3:$A$4</formula1></dataValidation></dataValidations>',
      ),
      removeRows(3, 2),
      SHEET,
    )
    expect(xml).toContain('<f>#REF!+SUM(#REF!)+A7+Data!#REF!</f>')
    expect(xml).toContain('sqref="A4:A6"')
    expect(xml).toContain('<formula>A4&gt;#REF!</formula>')
    expect(xml).toContain('<formula1>#REF!</formula1>')
    const ops = removeRows(3)
    expect(
      shiftCrossSheetFormulas(
        sheet('<row r="1"><c r="A1"><f>Data!A3+A3</f></c></row>'),
        SHEET,
        ops,
      ),
    ).toContain('<f>Data!#REF!+A3</f>')
    expect(
      shiftDefinedNames(
        '<workbook><definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">Data!$3:$3</definedName></definedNames></workbook>',
        SHEET,
        ops,
      ),
    ).toContain('>Data!#REF!<')
    expect(
      shiftChartReferences('<c:chart xmlns:c="c"><c:f>Data!$A$3:$D$3</c:f></c:chart>', SHEET, ops),
    ).toContain('<c:f>Data!#REF!</c:f>')
  })

  it('a rule whose first row is deleted is written for the first cell that stays', () => {
    const xml = applyStructuralOps(
      sheet(
        '',
        rule('A2:A9', 'A2&gt;5') +
          rule('B2 C5:C9', 'AND(B2&lt;$E2,B1&gt;0)') +
          '<dataValidations count="1"><dataValidation type="custom" sqref="D2:D9"><formula1>D2&lt;&gt;$F$1</formula1></dataValidation></dataValidations>',
      ),
      removeRows(2),
      SHEET,
    )
    expect(xml).toContain(`sqref="A2:A8"`)
    expect(xml).toContain('<formula>A2&gt;5</formula>')
    expect(xml).toContain('sqref="C4:C8"')
    expect(xml).toContain('<formula>AND(C4&lt;$E4,C3&gt;0)</formula>')
    expect(xml).toContain('<formula1>D2&lt;&gt;$F$1</formula1>')
  })

  it('a rule stays with its cells when its first row moves inside it', () => {
    const xml = applyStructuralOps(
      sheet('', rule('A2:A9', 'A2&gt;$C$1')),
      [{ kind: 'move-rows', index: 1, count: 1, before: 5 }],
      SHEET,
    )
    expect(xml).toContain('sqref="A2:A9"')
    expect(xml).toContain('<formula>A2&gt;$C$1</formula>')
  })

  it('an x14 rule whose first row is deleted is written for the first cell that stays', () => {
    const xml = applyStructuralOps(
      sheet(
        '',
        '<extLst><ext><x14:dataValidations count="1"><x14:dataValidation type="custom"><x14:formula1><xm:f>A2&gt;Other!$B$1</xm:f></x14:formula1><xm:sqref>A2:A9</xm:sqref></x14:dataValidation></x14:dataValidations></ext></extLst>',
      ),
      removeRows(2),
      SHEET,
    )
    expect(xml).toContain('<xm:f>A2&gt;Other!$B$1</xm:f>')
    expect(xml).toContain('<xm:sqref>A2:A8</xm:sqref>')
  })

  it('a filter whose cells are all deleted goes', () => {
    const xml = applyStructuralOps(
      sheet('', '<autoFilter ref="A2:B3"><filterColumn colId="0"/></autoFilter>'),
      removeRows(2, 2),
      SHEET,
    )
    expect(xml).not.toContain('autoFilter')
  })
})

describe('the edge of the grid', () => {
  it('a column format to the last column stays inside the grid, a merged row stays whole', () => {
    const xml = applyStructuralOps(
      sheet(
        '',
        '<mergeCells count="2"><mergeCell ref="A5:XFD5"/><mergeCell ref="XFD7:XFD8"/></mergeCells>',
        '<cols><col min="3" max="16384" width="9"/><col min="16384" max="16384" width="9"/></cols>',
      ),
      insertColumn,
      SHEET,
    )
    expect(xml).toContain('<cols><col min="4" max="16384" width="9"/></cols>')
    const one = sheet('', '', '<cols><col min="2" max="2" width="9"/></cols>')
    expect(
      applyStructuralOps(one, [{ kind: 'remove-cols', index: 1, count: 1 }], 'Data'),
    ).not.toContain('<cols')
    expect(xml).toContain('<mergeCells count="1"><mergeCell ref="A5:XFD5"/></mergeCells>')
  })

  it('an insert that pushes a value off the grid is refused, a format goes', () => {
    const lastRow = (cell: string) => sheet(`<row r="1048576">${cell}</row>`)
    expect(applyStructuralOps(lastRow('<c r="A1048576" s="1"/>'), insertRow, SHEET)).toContain(
      '<sheetData></sheetData>',
    )
    expect(() =>
      applyStructuralOps(lastRow('<c r="A1048576"><v>1</v></c>'), insertRow, SHEET),
    ).toThrow(/last row/)
    const lastColumn = (cell: string) => sheet(`<row r="1">${cell}</row>`)
    expect(applyStructuralOps(lastColumn('<c r="XFD1" s="1"/>'), insertColumn, SHEET)).toContain(
      '<row r="1"></row>',
    )
    expect(() =>
      applyStructuralOps(lastColumn('<c r="XFD1"><f>A1</f></c>'), insertColumn, SHEET),
    ).toThrow(/last column/)
  })
})
