// SPDX-License-Identifier: Apache-2.0
// Every place of a worksheet that holds a formula, read and rewritten by span: cells, rules, validations, links and the x14 extension's.
import {
  escapeElementText,
  scanElements,
  setAttribute,
  spliceSpans,
  strictTagAttributes,
} from '@gladoffice/ooxml-repair/opc'
import { decodeXlsxEscapes, encodeXlsxEscapes } from '../gateway/xlsx-escapes'
import { areasOf, moveFormula, moveLocation, offsetInRule, type Move } from './move-references'

/// a text box's or threshold's formula and a link's place stand in an attribute
const FORMULA_ATTRIBUTES = new Map([
  ['cfvo', ['val']],
  ['hyperlink', ['location']],
  ['sp', ['textlink']],
  ['formControlPr', ['fmlaLink', 'fmlaRange', 'fmlaTxbx']],
  // the cell a query of a connection asks for its value
  ['parameter', ['cell']],
])

const FORMULA_ELEMENTS = new Set([
  'f',
  'formula',
  'formula1',
  'formula2',
  // the ranges of a filtered chart; a rule's own ranges name no sheet and are left alone
  'sqref',
  'calculatedColumnFormula',
  'totalsRowFormula',
])

/// The tag of the cell whose formula starts at `start`: a cell's formula is its first child
/// (CT_Cell), which no other element named f is of a `c`.
export function cellTagBefore(xml: string, start: number): string | undefined {
  const tag = xml.slice(xml.lastIndexOf('<', start - 1), start)
  return /^<(?:[\w.-]+:)?c[\s>]/.test(tag) ? tag : undefined
}

type FormulaLocationKind = 'formula' | 'location'

/// Every place a worksheet, table, chart or drawing part keeps formula text, through `edit`:
/// elements named f in any prefix (<f>, <xm:f> of x14 validation, formatting and
/// sparklines, <c:f> or a default-namespace chart <f>), formula, formula1 and formula2,
/// a table's calculatedColumnFormula and totalsRowFormula, cfvo@val, the textlink of a
/// linked text box and the cells of a form control (kind formula), and
/// the location of a hyperlink that stays in this workbook (kind location; one with an r:id
/// opens another file). Read with the package's XML reader: named and numeric character
/// references and CDATA decoded, attributes in either quote; written back escaped. An
/// element holding other elements or none (a shared-formula follower) is left alone; a
/// part that is not well-formed fails, since its references could not all be read.
export function editFormulaLocations(
  xml: string,
  edit: (text: string, kind: FormulaLocationKind, formulaStart?: number) => string,
  options: {
    /** a slice of a part (the text around or inside sheetData) */
    readonly fragment?: boolean
    /** the `ref` of a shared or array formula's <f> (its anchor range), and the input cells
     *  `r1` and `r2` of a data table; null for one of these that is deleted */
    readonly anchor?: ((ref: string, name: string) => string | null) | undefined
  } = {},
): string {
  const elements = scanElements(
    xml,
    (local) => FORMULA_ELEMENTS.has(local) || FORMULA_ATTRIBUTES.has(local),
    options.fragment,
  )
  if (elements === null) throw new Error('A part could not be read to rewrite its formulas.')
  const unreadable = (): never => {
    throw new Error('A part has a formula location whose attributes cannot be read.')
  }
  const spans: { start: number; end: number; text: string }[] = []
  for (const element of elements) {
    if (FORMULA_ELEMENTS.has(element.local)) {
      if (options.anchor && element.local === 'f' && /\s(?:ref|r[12])\s*=/.test(element.tag)) {
        const attributes = strictTagAttributes(element.tag) ?? unreadable()
        let tag = element.tag
        for (const name of ['ref', 'r1', 'r2']) {
          const ref = attributes.get(name)
          const moved = ref && options.anchor(ref, name)
          if (moved === null) tag = setAttribute(tag, name.replace('r', 'del'), '1')
          else if (moved && moved !== ref) tag = setAttribute(tag, name, moved)
        }
        if (tag !== element.tag)
          spans.push({ start: element.start, end: element.tagEnd, text: tag })
      }
      if (element.text === undefined) continue
      // only a cell's formula has the cell text's `_xHHHH_` escapes: a chart's and the x14
      // extension's are plain strings
      const isCell = element.local === 'f' && cellTagBefore(xml, element.start) !== undefined
      const text = isCell ? decodeXlsxEscapes(element.text) : element.text
      const edited = edit(text, 'formula', element.local === 'f' ? element.start : undefined)
      if (edited !== text) {
        spans.push({
          start: element.contentStart,
          end: element.contentEnd,
          text: escapeElementText(isCell ? encodeXlsxEscapes(edited) : edited),
        })
      }
      continue
    }
    const attributes = strictTagAttributes(element.tag) ?? unreadable()
    // r:id (any prefix): the link opens another file, its location is that file's
    if (element.local === 'hyperlink' && [...attributes.keys()].some((key) => /:id$/.test(key)))
      continue
    let tag = element.tag
    for (const name of FORMULA_ATTRIBUTES.get(element.local)!) {
      const value = attributes.get(name)
      if (value === undefined) continue
      const edited = edit(value, element.local === 'hyperlink' ? 'location' : 'formula')
      if (edited !== value) tag = setAttribute(tag, name, edited)
    }
    if (tag !== element.tag) spans.push({ start: element.start, end: element.tagEnd, text: tag })
  }
  return spliceSpans(xml, spans)
}

/// True when any formula location of the part (editFormulaLocations) satisfies `test`.
export function someFormulaLocation(
  xml: string,
  test: (text: string, kind: FormulaLocationKind) => boolean,
): boolean {
  let found = false
  editFormulaLocations(xml, (text, kind) => {
    if (!found && test(text, kind)) found = true
    return text
  })
  return found
}

/// A validation that loses some of its ranges, its formulas written for the first cell of
/// those it keeps.
export function onFewerRanges(entry: string, was: string[], now: string[]): string {
  const [from, to] = [was, now].map((ranges) => areasOf(ranges.join(' '))[0])
  if (!from || !to) return entry
  const rows = to.startRow - from.startRow
  const columns = to.startColumn - from.startColumn
  return editFormulaLocations(entry, (text) => offsetInRule(text, rows, columns), {
    fragment: true,
  })
}

/// Every formula location after `move`, in a part whose unqualified references read `home`
/// ('' when they can only read another sheet than the move's).
export function moveFormulaLocations(
  xml: string,
  home: string,
  move: Move,
  fragment = false,
  anchor?: (ref: string, name: string) => string | null,
): string {
  return editFormulaLocations(
    xml,
    (text, kind) => (kind === 'location' ? moveLocation : moveFormula)(text, home, move),
    { fragment, anchor },
  )
}
