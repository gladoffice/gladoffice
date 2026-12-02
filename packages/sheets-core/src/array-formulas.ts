// SPDX-License-Identifier: Apache-2.0
// Array and data-table formulas before the formula engine (IronCalc) evaluates a workbook:
// it refuses a legacy array formula, evaluates no arrays and reads a dynamic-array formula
// with implicit intersection, so those cells keep their stored values and their dependents
// read Excel's results. The Sheets save (apps/sheets formula-cache.ts) and the CLI's
// recalculation (packages/cli xlsx-engine.ts) both rewrite worksheets with it.
//
// One forward pass with indexOf, never a regular expression over a whole cell: a pattern
// such as `<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)` scans to the end of the text again for every
// unclosed `<c`, quadratic in a malformed or hostile worksheet.

const ARRAY_TYPE = /\bt="(?:array|dataTable)"/
const CM = /\scm="[^"]*"/

/** Where the next tag named `name` (not a longer name such as `<col`) starts, or -1. */
function tagStart(xml: string, name: string, from: number): number {
  const open = `<${name}`
  for (let i = xml.indexOf(open, from); i >= 0; i = xml.indexOf(open, i + 1)) {
    if (/[\s/>]/.test(xml[i + open.length] ?? '')) return i
  }
  return -1
}

/** The cell `<c …>…</c>` with only its stored value when it holds an array or data-table formula. */
function valueOnly(cell: string, openEnd: number): string {
  const f = tagStart(cell, 'f', openEnd)
  if (f < 0) return cell
  const fOpenEnd = cell.indexOf('>', f)
  if (fOpenEnd < 0 || !ARRAY_TYPE.test(cell.slice(f, fOpenEnd))) return cell
  const fEnd = cell[fOpenEnd - 1] === '/' ? fOpenEnd + 1 : cell.indexOf('</f>', fOpenEnd) + 4
  if (fEnd < 4) return cell
  return cell.slice(0, openEnd).replace(CM, '') + cell.slice(openEnd, f) + cell.slice(fEnd)
}

/** A worksheet whose array and data-table formula cells hold only their stored values. */
export function arrayFormulasAsValues(worksheetXml: string): string {
  let out = ''
  let done = 0
  for (let start = tagStart(worksheetXml, 'c', 0); start >= 0;) {
    const openEnd = worksheetXml.indexOf('>', start)
    if (openEnd < 0) break
    const selfClosing = worksheetXml[openEnd - 1] === '/'
    const close = selfClosing ? openEnd - 1 : worksheetXml.indexOf('</c>', openEnd)
    if (close < 0) break
    const end = selfClosing ? openEnd + 1 : close + 4
    if (!selfClosing) {
      out +=
        worksheetXml.slice(done, start) + valueOnly(worksheetXml.slice(start, end), openEnd - start)
      done = end
    }
    start = tagStart(worksheetXml, 'c', end)
  }
  return done === 0 ? worksheetXml : out + worksheetXml.slice(done)
}
