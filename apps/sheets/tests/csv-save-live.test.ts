// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, CSV and TSV Save: what Save writes for the cells of a CSV
// file, on a live sheet with the app's display rules (General cut to the column, ####).
import { LocaleType, Univer, type ICellData } from '@univerjs/core'
import { FUniver } from '@univerjs/core/lib/facade'
import { FontCache, UniverRenderEnginePlugin } from '@univerjs/engine-render'
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import '@univerjs/sheets/facade'
import { UniverSheetsNumfmtPlugin } from '@univerjs/sheets-numfmt'
import '@univerjs/sheets-numfmt/facade'
import { UniverSheetsConditionalFormattingPlugin } from '@univerjs/preset-sheets-conditional-formatting'
import { afterEach, expect, it, vi } from 'vitest'
import * as csv from '@gladoffice/xlsx-gateway/gateway/csv-import'
import { regionFormats, useRegionFormats } from '@gladoffice/sheets-core/region-formats'
import { activeSheetCsvRequest } from '../src/renderer/csv-export'
import { csvSourceField, type CsvSourceField } from '../src/renderer/csv-source'
import { csvImportValues } from '../src/renderer/data-tools-actions'
import { installNumberFormatFix } from '../src/renderer/numfmt-fix'
import { characterWidthToPixels, paddedBaseColumnWidth } from '../src/renderer/univer-sync/load'
import type { UniverRuntime } from '../src/renderer/univer-state'

const univers: Univer[] = []
afterEach(() => {
  univers.splice(0).forEach((univer) => univer.dispose())
  useRegionFormats(undefined)
  vi.restoreAllMocks()
})

/** `text` open as the engine reads it, at `width` characters a column (else the default). */
function opened(text: string, width = paddedBaseColumnWidth(undefined)) {
  const univer = new Univer({ locale: LocaleType.EN_US, locales: { [LocaleType.EN_US]: {} } })
  univers.push(univer)
  univer.registerPlugin(UniverRenderEnginePlugin)
  univer.registerPlugin(UniverFormulaEnginePlugin)
  univer.registerPlugin(UniverSheetsPlugin)
  univer.registerPlugin(UniverSheetsNumfmtPlugin)
  univer.registerPlugin(UniverSheetsConditionalFormattingPlugin)
  const univerAPI = FUniver.newAPI(univer)
  const rows = csvImportValues(text, csv, false)!
  const cellData: Record<number, Record<number, ICellData>> = {}
  rows.forEach((row, r) => {
    cellData[r] = {}
    row.forEach((cell, c) => {
      if (cell.v !== '') cellData[r]![c] = { ...cell, t: typeof cell.v === 'number' ? 2 : 1 }
    })
  })
  univerAPI.createWorkbook({
    id: 'book',
    sheetOrder: ['s1'],
    sheets: {
      s1: {
        id: 's1',
        name: 'Sheet1',
        cellData,
        rowCount: 50,
        columnCount: 20,
        defaultColumnWidth: characterWidthToPixels(width),
      },
    },
  })
  const runtime = { univer, univerAPI } as unknown as UniverRuntime
  installNumberFormatFix(runtime)
  const ctx = { univerRef: { current: runtime }, lazyWorkbookRef: { current: null } }
  const sheet = univerAPI.getActiveWorkbook()!.getActiveSheet()!
  const { delimiter } = csv.csvDelimiter(text, regionFormats().decimal === ',')
  const content = (source?: CsvSourceField) =>
    (activeSheetCsvRequest(ctx, 'csv', source) as { content: string }).content
  /** Save, and the sheet's own text without the file's (Export, or another file's Save As) */
  return { sheet, save: () => content(csvSourceField(text, delimiter)), exported: () => content() }
}

const FILE =
  'phone,rate,day,code,id,price,exp\r\n' +
  '7028015141,0.123456789012,2024-01-05,007,1234567890123456,1.50,1e5\r\n' +
  'x,1,2,3,4,5,6\r\n'

it('an untouched CSV cell is written back as the file had it, at any column width', () => {
  for (const width of [undefined, 3, 40]) {
    const { sheet, save } = opened(FILE, width)
    sheet.getRange('A3').setValue('y')
    expect(save(), String(width)).toBe(FILE.replace('\nx,', '\ny,'))
  }
})

it('a CSV cell is written by its number format, never cut to the column', () => {
  // jsdom measures no text
  vi.spyOn(FontCache, 'getMeasureText').mockImplementation(
    (text) => ({ width: text.length * 7 }) as ReturnType<typeof FontCache.getMeasureText>,
  )
  const { sheet, save, exported } = opened('n,m\r\n1.50,2\r\n3,4\r\n5,6\r\n', 3)
  sheet.getRange('A2').setValue(7028015141)
  sheet.getRange('B2').setValue(0.123456789012)
  sheet.getRange('A3').setValue(1234567.891).setNumberFormat('#,##0.00')
  sheet.getRange('B3').setValue(5).setNumberFormat('_("$"* #,##0.00_)')
  sheet.getRange('A4').setValue(true)
  // a format set on a value nobody changed is the user's edit too
  sheet.getRange('B4').setNumberFormat('0.00')
  expect(sheet.getRange('A3').getDisplayValue()).toMatch(/^#+$/)
  const text = save()
  expect(text.replace(/\u00a0/g, ' ')).toBe(
    'n,m\r\n7028015141,0.123456789012\r\n"1,234,567.89", $5.00 \r\nTRUE,6.00\r\n',
  )
  expect(exported()).toBe(text)
})

it('a deleted row never shortens the numbers after it', () => {
  const { sheet, save } = opened('id\r\n1\r\n7028015141\r\n0.123456789012\r\n')
  sheet.deleteRow(1)
  expect(save()).toBe('id\r\n7028015141\r\n0.123456789012\r\n')
})

it("a decimal-comma region's numbers and dates come back as the file had them", () => {
  useRegionFormats('DE')
  const file = 'n;d;big\r\n1,50;2024-01-05;7028015141,25\r\n2;x;3\r\n'
  const { sheet, save, exported } = opened(file)
  sheet.getRange('A3').setValue(2.5)
  expect(save()).toBe(file.replace('\n2;', '\n2,5;'))
  expect(exported()).toBe('n;d;big\r\n1,5;5.1.2024;7028015141,25\r\n2,5;x;3\r\n')
})
