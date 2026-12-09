// SPDX-License-Identifier: Apache-2.0

/// One CSV or TSV field as Sheets writes it (spreadsheet.md, CSV delimiter). A CSV field also
/// quotes a semicolon or a tab, which Excel leaves bare: the delimiter rule counts them outside
/// quotes, so `ACME;Ltd,3` on every row would reopen split at the semicolon. A rich-text cell's
/// display text is its document's dataStream, closed by CR LF: that end is not the cell's text.
export function csvField(text: string, delimiter = ','): string {
  const normalized = text.replace(/\r\n$/, '').replace(/\r\n|\r/g, '\n')
  const quoted = delimiter === ',' ? /[",;\t\n]/ : /["\n]/
  return normalized.includes(delimiter) || quoted.test(normalized)
    ? `"${normalized.replace(/"/g, '""')}"`
    : normalized
}
