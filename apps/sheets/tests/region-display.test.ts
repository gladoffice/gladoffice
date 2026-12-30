// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Region formats (owner decision, 2026-12-07)
import { afterEach, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { blankXlsxBuffer } from '@gladoffice/xlsx-gateway/glad/csv-import'
import { disposeGrids, liveGrid } from './helpers/live-grid'
import { loadXlsxEngine } from './xlsx-wasm-engine'
import { regionFormats, useRegionFormats } from '@gladoffice/sheets-core/region-formats'
import { fixFormattedValue, formatGeneral } from '../src/renderer/numfmt-fix'

afterEach(disposeGrids)
afterEach(() => useRegionFormats(undefined))

it("the grid's formatter and the engine take the Region", () => {
  useRegionFormats('DE')
  // General, shrunk to the column or not
  expect(formatGeneral(1234.5, 11)).toBe('1234,5')
  expect(formatGeneral(3.14159265, 5)).toBe('3,142')
  // what Univer's formatter shows once it has the same locale is left alone
  expect(fixFormattedValue('#,##0.00', 1234.5, '1.234,50')).toBeNull()
  // Excel's system long date in the region's words (the grid's spaces are no-break)
  const longDate = fixFormattedValue('[$-F800]dddd, mmmm dd, yyyy', 42438, 'Wednesday')
  expect(longDate?.replace(/\s/g, ' ')).toBe('Mittwoch, 9. März 2016')
  useRegionFormats(undefined)
  expect(formatGeneral(1234.5, 11)).toBe('1234.5')
})

it('a German grid shows the workbook’s number, short date and currency', async () => {
  useRegionFormats('DE')
  const parts = unzipSync(new Uint8Array(await blankXlsxBuffer('Sales', ['#,##0.00 "€"'])))
  const path = 'xl/worksheets/sheet1.xml'
  const row =
    '<row r="1"><c r="A1"><v>1234.5</v></c><c r="B1" s="1"><v>42438</v></c><c r="C1" s="2"><v>1234.5</v></c></row>'
  parts[path] = strToU8(
    strFromU8(parts[path]!)
      .replace('A1:A1', 'A1:C1')
      .replace('</sheetData>', row + '</sheetData>'),
  )
  const engine = await loadXlsxEngine()
  const file = engine.open(zipSync(parts), 'sales.xlsx', 'en', regionFormats().shortDate)
  const { sheet } = liveGrid(engine, file, 20)
  const shown = sheet
    .getRange('A1:C1')
    .getDisplayValues()[0]!
    .map((v) => v.replaceAll('\u00a0', ' '))
  expect(shown).toEqual(['1234,5', '9.3.2016', '1.234,50 €'])
})
