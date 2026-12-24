// SPDX-License-Identifier: Apache-2.0
// Every place of a worksheet that holds a formula, read and rewritten by span: cells, rules, validations, links and the x14 extension's.
import {
  scanElements,
  setAttribute,
  spliceSpans,
  strictTagAttributes,
} from '@gladoffice/ooxml-repair/opc'
import { formatSheetQualifier, sameSheetName, splitSheetLocation } from './sheet-references'
import {
  type StructuralOp,
  rowColumnOps,
  type Axis,
  type Shift,
  axisOf,
  toShift,
  shiftFormulaText,
  escapeXmlText,
} from '../gateway/xlsx-structure'

const FORMULA_ELEMENTS = new Set([
  'f',
  'formula',
  'formula1',
  'formula2',
  'calculatedColumnFormula',
  'totalsRowFormula',
])

const RULES = new Set(['cfRule', 'dataValidation'])

export type FormulaLocationKind = 'formula' | 'location'

/// Every place a worksheet, table or chart part keeps formula text, through `edit`:
/// elements named f in any prefix (<f>, <xm:f> of x14 validation, formatting and
/// sparklines, <c:f> or a default-namespace chart <f>), formula, formula1 and formula2,
/// a table's calculatedColumnFormula and totalsRowFormula and cfvo@val (kind formula), and
/// the location of a hyperlink that stays in this workbook (kind location; one with an r:id
/// opens another file). Read with the package's XML reader: named and numeric character
/// references and CDATA decoded, attributes in either quote; written back escaped. An
/// element holding other elements or none (a shared-formula follower) is left alone; a
/// part that is not well-formed fails, since its references could not all be read.
export function editFormulaLocations(
  xml: string,
  edit: (text: string, kind: FormulaLocationKind) => string,
  options: {
    /** a slice of a part (the text around or inside sheetData) */
    readonly fragment?: boolean
    /** the `ref` of a shared or array formula's <f> (its anchor range) */
    readonly anchor?: (ref: string) => string
    /** what formats and validations hold is left as it is */
    readonly besideRules?: boolean
  } = {},
): string {
  const elements = scanElements(
    xml,
    (local) =>
      FORMULA_ELEMENTS.has(local) ||
      local === 'cfvo' ||
      local === 'hyperlink' ||
      (options.besideRules === true && RULES.has(local)),
    options.fragment,
  )
  if (elements === null) throw new Error('A part could not be read to rewrite its formulas.')
  const unreadable = (): never => {
    throw new Error('A part has a formula location whose attributes cannot be read.')
  }
  const spans: { start: number; end: number; text: string }[] = []
  let ruleEnd = 0
  for (const element of elements) {
    if (RULES.has(element.local)) ruleEnd = element.contentEnd
    if (element.start < ruleEnd) continue
    if (FORMULA_ELEMENTS.has(element.local)) {
      if (options.anchor && element.local === 'f' && /\sref\s*=/.test(element.tag)) {
        const ref = (strictTagAttributes(element.tag) ?? unreadable()).get('ref')
        const moved = ref === undefined ? ref : options.anchor(ref)
        if (moved !== ref && moved !== undefined) {
          spans.push({
            start: element.start,
            end: element.tagEnd,
            text: setAttribute(element.tag, 'ref', moved),
          })
        }
      }
      if (element.text === undefined) continue
      const edited = edit(element.text, 'formula')
      if (edited !== element.text) {
        spans.push({
          start: element.contentStart,
          end: element.contentEnd,
          text: escapeXmlText(edited),
        })
      }
      continue
    }
    const attributes = strictTagAttributes(element.tag) ?? unreadable()
    const name = element.local === 'cfvo' ? 'val' : 'location'
    const value = attributes.get(name)
    if (value === undefined) continue
    // r:id (any prefix): the link opens another file, its location is that file's
    if (element.local === 'hyperlink' && [...attributes.keys()].some((key) => /:id$/.test(key)))
      continue
    const edited = edit(value, element.local === 'cfvo' ? 'formula' : 'location')
    if (edited !== value) {
      spans.push({
        start: element.start,
        end: element.tagEnd,
        text: setAttribute(element.tag, name, edited),
      })
    }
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

/// A hyperlink location on sheetName with its cell moved by the shift. A destination the
/// shift deletes keeps its text, as before locations moved: a link is not a formula, and
/// deleting the cells it opens must not fail the save.
export function shiftLocation(
  location: string,
  sheetName: string,
  shift: Shift,
  axis: Axis,
): string {
  const split = splitSheetLocation(location)
  if (split === undefined || !sameSheetName(split.sheet, sheetName)) return location
  const target = shiftFormulaText(split.target, sheetName, shift, axis)
  return target === split.target || target.includes('#REF!')
    ? location
    : `${formatSheetQualifier(split.sheet)}!${target}`
}

/// Every formula location of a part shifted for a row/column op on sheetName: in another
/// sheet's part only references qualified with sheetName move; in a part of the sheet
/// itself (ownSheet: a table on it) unqualified references move too.
export function shiftFormulaLocations(
  xml: string,
  sheetName: string,
  ops: readonly StructuralOp[],
  ownSheet: boolean,
): string {
  let result = xml
  for (const op of rowColumnOps(ops)) {
    const axis: Axis = axisOf(op)
    const shift = toShift(op)
    result = editFormulaLocations(result, (text, kind) =>
      kind === 'location'
        ? shiftLocation(text, sheetName, shift, axis)
        : shiftFormulaText(text, sheetName, shift, axis, !ownSheet),
    )
  }
  return result
}

/// A table part on the edited sheet: its calculated and totals formulas read that sheet
/// unqualified, so they move with its rows and columns.
export function shiftOwnTableFormulas(
  tableXml: string,
  sheetName: string,
  ops: readonly StructuralOp[],
): string {
  return shiftFormulaLocations(tableXml, sheetName, ops, true)
}
