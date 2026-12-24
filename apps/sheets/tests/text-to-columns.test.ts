// SPDX-License-Identifier: Apache-2.0
// Data › Text to Columns (docs/spec/editors.md, Sheets): Univer's own command clears one
// column too many and ignores the selection's first row; ours writes exactly the fields.
import {
  ICommandService,
  IUniverInstanceService,
  LocaleType,
  LogLevel,
  Univer,
  UniverInstanceType,
  UndoCommand,
  type Workbook,
} from '@univerjs/core'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import { afterEach, describe, expect, it } from 'vitest'
import { useRegionFormats } from '@gladoffice/sheets-core/region-formats'
import { SPLIT_TEXT_TO_COLUMNS_ID, registerTextToColumns } from '../src/renderer/text-to-columns'

const COMMA = 2 // SplitDelimiterEnum.Comma
const SEMICOLON = 4

afterEach(() => useRegionFormats(undefined))

function sheetWith(cells: Record<number, Record<number, { v?: unknown; f?: string; s?: object }>>) {
  const univer = new Univer({ logLevel: LogLevel.ERROR, locale: LocaleType.EN_US, locales: {} })
  univer.registerPlugin(UniverSheetsPlugin)
  const injector = univer.__getInjector()
  univer.createUnit(UniverInstanceType.UNIVER_SHEET, {
    id: 'wb',
    sheetOrder: ['s'],
    name: 'wb',
    styles: {},
    sheets: { s: { id: 's', name: 'S', rowCount: 30, columnCount: 6, cellData: cells } },
  })
  const commands = injector.get(ICommandService)
  registerTextToColumns(commands)
  // Undo acts on the focused workbook
  injector.get(IUniverInstanceService).focusUnit('wb')
  const sheet = injector
    .get(IUniverInstanceService)
    .getUnit<Workbook>('wb')!
    .getSheetBySheetId('s')!
  const value = (row: number, col: number) => sheet.getCell(row, col)?.v ?? null
  const formula = (row: number, col: number) => sheet.getCell(row, col)?.f ?? null
  const split = (startRow: number, endRow: number, column = 0, delimiter = COMMA) =>
    commands.executeCommand(SPLIT_TEXT_TO_COLUMNS_ID, {
      unitId: 'wb',
      subUnitId: 's',
      range: { startRow, endRow, startColumn: column, endColumn: column },
      delimiter,
    })
  return { univer, commands, injector, value, formula, split, sheet }
}

describe('Text to Columns', () => {
  it('writes only the split fields and leaves the next column alone', async () => {
    const t = sheetWith({ 0: { 0: { v: 'one,two' }, 2: { v: 'KEEP C' } } })
    expect(await t.split(0, 0)).toBe(true)
    expect([t.value(0, 0), t.value(0, 1), t.value(0, 2)]).toEqual(['one', 'two', 'KEEP C'])
  })

  it('keeps a formula right of the split fields', async () => {
    const t = sheetWith({ 0: { 0: { v: 'a,b' }, 2: { f: '=1+1', v: 2 } } })
    expect(await t.split(0, 0)).toBe(true)
    expect(t.formula(0, 2)).toBe('=1+1')
  })

  it('splits a selection that does not start on the first row', async () => {
    const t = sheetWith({ 9: { 0: { v: 'one,two' } } })
    expect(await t.split(9, 9)).toBe(true)
    expect([t.value(9, 0), t.value(9, 1)]).toEqual(['one', 'two'])
  })

  it('splits every row of a range with a blank row, and leaves the blank row alone', async () => {
    const t = sheetWith({
      4: { 1: { v: 'a,b' } },
      5: { 2: { v: 'beside the blank' } },
      6: { 1: { v: 'c,d,e' } },
    })
    expect(await t.split(4, 6, 1)).toBe(true)
    expect([t.value(4, 1), t.value(4, 2)]).toEqual(['a', 'b'])
    expect(t.value(5, 2)).toBe('beside the blank')
    expect([t.value(6, 1), t.value(6, 2), t.value(6, 3)]).toEqual(['c', 'd', 'e'])
  })

  it('reads each field by the Region', async () => {
    useRegionFormats('DE')
    const t = sheetWith({
      0: { 0: { v: '1.234;1,5;1.5.2024;1.56;007;5,50 €' }, 5: { s: { n: { pattern: '@' } } } },
    })
    expect(await t.split(0, 0, 0, SEMICOLON)).toBe(true)
    expect([0, 1, 2, 3, 4].map((column) => t.value(0, column))).toEqual([
      1234,
      1.5,
      45413,
      '1.56',
      7,
    ])
    expect(t.sheet.getCellStyle(0, 2)?.n?.pattern).toBe('d.m.yyyy')
    // a cell formatted as Text keeps the field
    expect(t.value(0, 5)).toBe('5,50 €')
  })

  it('en-US reads each field as typing does', async () => {
    const t = sheetWith({
      0: { 0: { v: '1,234;12%;3/4/2024;02134;12:30;1/2' }, 5: { s: { n: { pattern: '@' } } } },
    })
    expect(await t.split(0, 0, 0, SEMICOLON)).toBe(true)
    expect([0, 1, 2, 3].map((column) => t.value(0, column))).toEqual([1234, 0.12, 45355, 2134])
    expect(t.value(0, 4)).toBeCloseTo(12.5 / 24, 9)
    expect(t.sheet.getCellStyle(0, 0)?.n?.pattern).toBe('#,##0')
    // a cell formatted as Text keeps the field
    expect(t.value(0, 5)).toBe('1/2')
  })

  it('undo restores the cells as they were', async () => {
    const t = sheetWith({ 9: { 0: { v: 'one,two' }, 1: { v: 'was B' } } })
    expect(await t.split(9, 9)).toBe(true)
    expect(t.value(9, 1)).toBe('two')
    expect(await t.commands.executeCommand(UndoCommand.id)).toBe(true)
    expect([t.value(9, 0), t.value(9, 1)]).toEqual(['one,two', 'was B'])
  })
})
