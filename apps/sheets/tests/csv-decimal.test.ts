// SPDX-License-Identifier: Apache-2.0
// The case table the engine's csv_import_tests.rs reads too (spreadsheet.md, CSV decimal
// separator).
import { afterEach, expect, it } from 'vitest'
import { regionCsvMarks, useRegionFormats } from '@gladoffice/sheets-core/region-formats'
import * as csv from '@gladoffice/xlsx-gateway/gateway/csv-import'
import { csvImportValues } from '../src/renderer/data-tools-actions'
import cases from './fixtures/csv-decimals.json'

afterEach(() => useRegionFormats(undefined))

it('the decimal follows the shared case table', () => {
  for (const { name, region, decimal, marks, text, values } of cases) {
    useRegionFormats(region)
    expect(regionCsvMarks(decimal ?? undefined), name).toBe(marks ?? undefined)
    const cells = csvImportValues(text, csv, false, { decimal: decimal ?? undefined })
    expect(
      cells?.flat().map((cell) => cell.v),
      name,
    ).toEqual(values)
  }
})
