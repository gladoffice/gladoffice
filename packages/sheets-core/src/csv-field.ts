// SPDX-License-Identifier: Apache-2.0
import { regionFormats } from './region-formats'

/// The field separator Save as CSV writes: a semicolon where the Region's decimal is a comma,
/// as Excel does there, else a comma (spreadsheet.md, Region formats; owner, 2026-12-09).
export const regionCsvDelimiter = (): ',' | ';' => (regionFormats().decimal === ',' ? ';' : ',')

/// One CSV or TSV field as Sheets writes it (spreadsheet.md, CSV delimiter). A comma CSV field
/// also quotes a semicolon or a tab, which Excel leaves bare: the delimiter rule counts them
/// outside quotes, so `ACME;Ltd,3` on every row would reopen split at the semicolon. A
/// semicolon CSV quotes a tab and a comma that is not between two digits for the same reason
/// (a one-column file has no semicolon to win the rule), and leaves a decimal `1,5` bare, but
/// not `1,2,3`.
/// `always`: quoted without need too, as the file being saved does.
export function csvField(text: string, delimiter = ',', always = false): string {
  const quoted =
    delimiter === ','
      ? /[",;\t\r\n]/
      : delimiter === ';'
        ? /["\t\r\n]|(?<!\d),|,(?!\d)|,.*,/
        : /["\r\n]/
  return always || text.includes(delimiter) || quoted.test(text)
    ? `"${text.replace(/"/g, '""')}"`
    : text
}
