// SPDX-License-Identifier: Apache-2.0
// The case table the engine's csv_import_tests.rs reads too (spreadsheet.md, CSV delimiter).
import { describe, expect, it } from 'vitest'
import { csvDelimiter } from '../src/gateway/csv-import'
import cases from './fixtures/csv-delimiters.json'

describe('csvDelimiter', () => {
  it('the delimiter follows the shared case table', () => {
    for (const { name, text, decimalComma, delimiter, alternative, commaDecimals } of cases as {
      name: string
      text: string
      decimalComma: boolean
      delimiter: string
      alternative?: string
      commaDecimals?: boolean
    }[]) {
      expect(csvDelimiter(text, decimalComma), name).toEqual({
        delimiter,
        ambiguous: alternative !== undefined,
        ...(alternative === undefined ? {} : { alternative }),
        ...(commaDecimals ? { commaDecimals } : {}),
      })
    }
  })
})
