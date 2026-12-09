// SPDX-License-Identifier: Apache-2.0
import { regionFormats } from './region-formats'

/// The field separator Save as CSV writes: a semicolon where the Region's decimal is a comma,
/// as Excel does there, else a comma (spreadsheet.md, Region formats; owner, 2026-12-09).
export const regionCsvDelimiter = (): ',' | ';' => (regionFormats().decimal === ',' ? ';' : ',')

/// One CSV or TSV field as Sheets writes it (spreadsheet.md, CSV delimiter). A comma CSV field
/// also quotes a semicolon or a tab, which Excel leaves bare: the delimiter rule counts them
/// outside quotes, so `ACME;Ltd,3` on every row would reopen split at the semicolon. A
/// semicolon CSV quotes a tab and a comma that is not between two digits for the same reason
/// (a one-column file has no semicolon to win the rule), and leaves a decimal `1,5` bare. A
/// rich-text cell's display text is its document's dataStream, closed by CR LF: that end is
/// not the cell's text.
export function csvField(text: string, delimiter = ','): string {
  const normalized = text.replace(/\r\n$/, '').replace(/\r\n|\r/g, '\n')
  const quoted =
    delimiter === ',' ? /[",;\t\n]/ : delimiter === ';' ? /["\t\n]|(?<!\d),|,(?!\d)/ : /["\n]/
  return normalized.includes(delimiter) || quoted.test(normalized)
    ? `"${normalized.replace(/"/g, '""')}"`
    : normalized
}
