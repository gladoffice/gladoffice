// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Region formats (owner decision, 2026-12-07)
import { afterEach, expect, it } from 'vitest'
import { useRegionFormats } from '@gladoffice/sheets-core/region-formats'
import { fixFormattedValue, formatGeneral } from '../src/renderer/numfmt-fix'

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
