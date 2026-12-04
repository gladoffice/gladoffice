// SPDX-License-Identifier: Apache-2.0
// Array and data-table formulas before the formula engine (IronCalc) evaluates a workbook:
// it refuses a legacy array formula, evaluates no arrays and reads a dynamic-array formula
// with implicit intersection, so those cells keep their stored values and their dependents
// read Excel's results. The Sheets save (apps/sheets formula-cache.ts) rewrites worksheets
// with it; the CLI recomputes no formula of a workbook with array formulas instead.
//
// One forward pass with indexOf, never a regular expression over a whole cell: a pattern
// such as `<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)` scans to the end of the text again for every
// unclosed `<c`, quadratic in a malformed or hostile worksheet.

// XML lets an attribute take either quote and spaces around its `=`
const ARRAY_TYPE = /\st\s*=\s*(["'])(?:array|dataTable)\1/
const CM = /\scm\s*=\s*(["'])[^"']*\1/
const TYPE = /\st\s*=\s*(["'])[^"']*\1/
const TEXT_TYPE = /\st\s*=\s*(["'])str\1/
/** What a formula with no stored result becomes: an error the app's save never
 * cache, so the cells that read it are left for Excel too (never read as a blank 0). */
const NO_RESULT = ' t="e"><v>#NAME?</v></c>'

/** Where the next tag named `name` (not a longer name such as `<col`) starts, or -1. */
function tagStart(xml: string, name: string, from: number): number {
  const open = `<${name}`
  for (let i = xml.indexOf(open, from); i >= 0; i = xml.indexOf(open, i + 1)) {
    if (/[\s/>]/.test(xml[i + open.length] ?? '')) return i
  }
  return -1
}

/** Whether a cell's content past its formula stores a value: a `<v>` that is neither
 * absent, self-closing (`<v/>`) nor empty (`<v></v>`), except that an empty text
 * (`t="str"`) is a formula's real "" result. */
function storesValue(open: string, rest: string): boolean {
  const v = tagStart(rest, 'v', 0)
  if (v < 0) return false
  if (TEXT_TYPE.test(open)) return true
  const openEnd = rest.indexOf('>', v)
  if (openEnd < 0 || rest[openEnd - 1] === '/') return false
  return !rest.startsWith('</v>', openEnd + 1)
}

/** The cell `<c …>…</c>` with only its stored value when it holds an array or data-table
 * formula, or #NAME? when it stores none. */
function valueOnly(cell: string, openEnd: number): string {
  const f = tagStart(cell, 'f', openEnd)
  if (f < 0) return cell
  const fOpenEnd = cell.indexOf('>', f)
  if (fOpenEnd < 0 || !ARRAY_TYPE.test(cell.slice(f, fOpenEnd))) return cell
  const fEnd = cell[fOpenEnd - 1] === '/' ? fOpenEnd + 1 : cell.indexOf('</f>', fOpenEnd) + 4
  if (fEnd < 4) return cell
  const open = cell.slice(0, openEnd).replace(CM, '')
  const rest = cell.slice(openEnd, f) + cell.slice(fEnd)
  return storesValue(open, rest) ? open + rest : open.replace(TYPE, '') + NO_RESULT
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
