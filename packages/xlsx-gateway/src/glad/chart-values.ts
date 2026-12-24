// SPDX-License-Identifier: Apache-2.0
// The blank cells of a chart's range: the model holds 0 for them and names them in `blanks`; the
// file leaves the point out, as Excel does, and its dispBlanksAs says how they plot
// (docs/spec/sheets-agent.md, Chart series). Text is 0 in Excel too.

/** `{ blanks }` for the empty cells of `cells`, nothing when there is none. */
export function blanksOf(cells: readonly unknown[]): { blanks?: number[] } {
  const blanks = cells.flatMap((cell, at) => (cell === null || cell === undefined ? [at] : []))
  return blanks.length > 0 ? { blanks } : {}
}

export function numPoints(values: readonly number[], blanks: readonly number[] = []): string {
  const gaps = new Set(blanks)
  return values
    .map((value, at) => (gaps.has(at) ? '' : `<c:pt idx="${at}"><c:v>${value}</c:v></c:pt>`))
    .join('')
}
