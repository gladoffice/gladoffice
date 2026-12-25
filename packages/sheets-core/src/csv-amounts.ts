// SPDX-License-Identifier: Apache-2.0
// The CSV fields that only the reader of typed values knows (`csvAmount`), looked up for the
// engine, so no second reader of money is kept there (docs/spec/editors/spreadsheet.md, Region
// formats, Typed values and CSV files).
import { amountHint } from '@gladoffice/platform/region-number'
import { regionCsvFormats, regionCsvMarks } from './region-formats'
import { csvAmount, ownUs } from './region-input'

/**
 * What the engine's `openCsv` reads a CSV's fields by. `marks`: the Region's,
 * then a line for each amount in `text`: field, value, cell style. `formats`: those cell
 * styles, from the third on, for `blankXlsxBuffer`, first the engine's own two for a grouped
 * number (`GROUPED_STYLE`). `shortDate`: none where dates stay text.
 */
export function regionCsvReading(
  text: string,
  decimal?: string,
): { marks: string; formats: string[]; shortDate: string | undefined } {
  const region = regionCsvFormats(decimal)
  const lines = new Map([['', regionCsvMarks(decimal)]])
  const formats = ['#,##0', '#,##0.00']
  // split at every delimiter, with and without the comma: a field the file does not have is
  // never looked up
  const hint = amountHint(region.locale)
  for (const [run] of hint.test(text) ? text.matchAll(/[^"\t\r\n;|]+/g) : [])
    for (const field of hint.test(run) ? [run, ...run.split(',')] : []) {
      if (field.length > 40 || !hint.test(field) || lines.has(field)) continue
      const read = csvAmount(field, region)
      if (!read) continue
      if (read.z && !formats.includes(read.z)) formats.push(read.z)
      lines.set(field, `${field}\t${read.v}\t${read.z ? formats.indexOf(read.z) + 2 : 0}`)
    }
  return {
    marks: [...lines.values()].join('\n'),
    formats,
    shortDate: ownUs(region) ? undefined : region.shortDate,
  }
}
