// SPDX-License-Identifier: Apache-2.0
// 3D references (Sheet1:Sheet4!C1) in live recalculation. Fixture formulas are cells
// of the Sheets corpus (48703.xlsx, FormulaSheetRange.xlsx).
import {
  ICommandService,
  IUniverInstanceService,
  LocaleType,
  LogLevel,
  Univer,
  UniverInstanceType,
} from '@univerjs/core'
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import { UniverSheetsFormulaPlugin } from '@univerjs/sheets-formula'
import { describe, expect, it } from 'vitest'

import {
  expandSheetRangeReferences,
  flattenUnionArguments,
  installSheetRangeReferences,
} from '../src/renderer/formula-3d-reference'

const sheets = ['Sheet1', 'Sheet2', 'Sheet3', 'Sheet4', 'My Sheet']

describe('expandSheetRangeReferences', () => {
  it('a 3D reference argument expands to one argument per sheet in tab order', () => {
    expect(expandSheetRangeReferences('=SUM(Sheet1:Sheet4!C1)', sheets)).toBe(
      '=SUM(Sheet1!C1,Sheet2!C1,Sheet3!C1,Sheet4!C1)',
    )
    expect(expandSheetRangeReferences('=SUM(Sheet2:Sheet3!A12:C12)+1', sheets)).toBe(
      '=SUM(Sheet2!A12:C12,Sheet3!A12:C12)+1',
    )
    // Quoted as Excel writes it, reversed ends, case-insensitive names, absolute refs.
    expect(expandSheetRangeReferences("=AVERAGE(1, 'sheet4:My Sheet'!$B$2 )", sheets)).toBe(
      "=AVERAGE(1, Sheet4!$B$2,'My Sheet'!$B$2 )",
    )
    expect(expandSheetRangeReferences('=COUNT(Sheet3:Sheet1!A:A)', sheets)).toBe(
      '=COUNT(Sheet1!A:A,Sheet2!A:A,Sheet3!A:A)',
    )
  })

  it('references that are not 3D arguments are left alone', () => {
    for (const formula of [
      '=SUM(Sheet1!C1,Sheet2!C1)',
      '=SUM(A1:Sheet2!B1)',
      '="Sheet1:Sheet4!C1"',
      '=Sheet1:Sheet4!C1',
      '=SUM(Sheet1:Sheet4!C1*2)',
      '=SUM(Sheet1:Other!C1)',
      "=SUM('My Sheet'!A1)",
    ])
      expect(expandSheetRangeReferences(formula, sheets)).toBe(formula)
  })
})

describe('flattenUnionArguments', () => {
  it('a union argument of SUM reads as one argument per reference', () => {
    // tdf136364.xlsx, Sheet1!E1 and E2; UnionSpillIntersectionOperatorTest.xlsx, Sheet1!F69..F107
    expect(flattenUnionArguments('=SUM((B2:B3,C4:C5,D6:D7))')).toBe('=SUM(B2:B3,C4:C5,D6:D7)')
    expect(flattenUnionArguments('=SUM((B2,C4,D6))')).toBe('=SUM(B2,C4,D6)')
    expect(flattenUnionArguments('=SUM((F25, (F25,F26)))')).toBe('=SUM(F25,F25,F26)')
    expect(flattenUnionArguments('=SUM(((F25,F26),F26))')).toBe('=SUM(F25,F26,F26)')
    expect(flattenUnionArguments('=SUM((F25, IF(TRUE,F26,F27)))')).toBe(
      '=SUM(F25,IF(TRUE,F26,F27))',
    )
    expect(flattenUnionArguments("=1+MAX(('My Sheet'!A1:A3, Sheet2!$B$2))")).toBe(
      "=1+MAX('My Sheet'!A1:A3,Sheet2!$B$2)",
    )
    expect(flattenUnionArguments('=IF(A1,SUM((B2,C4)),0)')).toBe('=IF(A1,SUM(B2,C4),0)')
  })

  it('a union that is not all references, or not an argument of such a function, is left alone', () => {
    for (const formula of [
      '=COUNT((F25, F26%))',
      '=RANK(A1,(B1,B2,B3),1)',
      '=AREAS((F25, F26))',
      '=SUM((1+2))',
      '=SUM((A1))',
      '="SUM((A1,B1))"',
      '=SUM((F31#, H31))',
    ])
      expect(flattenUnionArguments(formula)).toBe(formula)
  })
})

it('SUM over a 3D reference adds the cell on every sheet', async () => {
  const univer = new Univer({ logLevel: LogLevel.ERROR, locale: LocaleType.EN_US, locales: {} })
  univer.registerPlugin(UniverFormulaEnginePlugin)
  univer.registerPlugin(UniverSheetsPlugin)
  univer.registerPlugin(UniverSheetsFormulaPlugin)
  const installed = installSheetRangeReferences({ univer } as never)
  const ids = ['Sheet1', 'Sheet2', 'Sheet3', 'Sheet4']
  univer.createUnit(UniverInstanceType.UNIVER_SHEET, {
    id: 'wb',
    sheetOrder: ids,
    name: 'wb',
    styles: {},
    sheets: Object.fromEntries(
      ids.map((id) => [id, { id, name: id, rowCount: 5, columnCount: 5, cellData: {} }]),
    ),
  })
  const commands = univer.__getInjector().get(ICommandService)
  // 48703.xlsx: C1 is 2, 5, 6 and 7 on Sheet1..Sheet4; Sheet1!B2 caches 20.
  const values: Record<string, Record<number, Record<number, unknown>>> = {
    Sheet1: { 0: { 2: { v: 2 } }, 1: { 1: { f: '=SUM(Sheet1:Sheet4!C1)' } } },
    Sheet2: { 0: { 2: { v: 5 } } },
    Sheet3: { 0: { 2: { v: 6 } } },
    Sheet4: { 0: { 2: { v: 7 } } },
  }
  for (const id of [...ids].reverse())
    await commands.executeCommand('sheet.command.set-range-values', {
      unitId: 'wb',
      subUnitId: id,
      range: { startRow: 0, endRow: 1, startColumn: 0, endColumn: 2 },
      value: values[id],
    })
  const workbook = univer.__getInjector().get(IUniverInstanceService).getUnit('wb') as unknown as {
    getSheetBySheetId(id: string): { getCellRaw(row: number, column: number): { v?: unknown } }
  }
  const result = () => workbook.getSheetBySheetId('Sheet1').getCellRaw(1, 1)?.v
  await expect.poll(result, { timeout: 8000 }).toBe(20)
  // A later input on another sheet recalculates the cell.
  await commands.executeCommand('sheet.command.set-range-values', {
    unitId: 'wb',
    subUnitId: 'Sheet3',
    range: { startRow: 0, endRow: 0, startColumn: 2, endColumn: 2 },
    value: { 0: { 2: { v: 16 } } },
  })
  await expect.poll(result, { timeout: 8000 }).toBe(30)
  // The cell keeps the formula as written.
  expect((workbook.getSheetBySheetId('Sheet1').getCellRaw(1, 1) as { f?: string }).f).toBe(
    '=SUM(Sheet1:Sheet4!C1)',
  )
  installed.dispose()
  univer.dispose()
}, 30_000)
