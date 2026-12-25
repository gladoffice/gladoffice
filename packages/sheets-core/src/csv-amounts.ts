// SPDX-License-Identifier: Apache-2.0
// The CSV fields that only the reader of typed values knows (`csvAmount`), looked up for the
// engine, so no second reader of money is kept there (docs/spec/editors/spreadsheet.md, Region
// formats, Typed values and CSV files).
import { regionCsvFormats, regionCsvMarks } from './region-formats'
import { csvAmount } from './region-input'

/**
 * What the engine's `openCsv` reads a CSV's fields by; none in en-US. `marks`: the Region's,
 * then a line for each amount in `text`: field, value, cell style. `formats`: those cell
 * styles, from the third on, for `blankXlsxBuffer`.
 */
export function regionCsvReading(
  text: string,
  decimal?: string,
): { marks: string; formats: string[] } | undefined {
  const region = regionCsvFormats(decimal)
  if (!region) return undefined
  const lines = new Map([['', regionCsvMarks(decimal)!]])
  const formats: string[] = []
  // split at every delimiter, with and without the comma: a field the file does not have is
  // never looked up
  for (const [run] of text.matchAll(/[^"\t\r\n;|]+/g))
    for (const field of run.includes(',') ? [run, ...run.split(',')] : [run]) {
      if (field.length > 40 || !/[^\d.,-]/.test(field) || lines.has(field)) continue
      const read = csvAmount(field, region)
      if (!read) continue
      if (read.z && !formats.includes(read.z)) formats.push(read.z)
      lines.set(field, `${field}\t${read.v}\t${read.z ? formats.indexOf(read.z) + 2 : 0}`)
    }
  return { marks: [...lines.values()].join('\n'), formats }
}
