// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// GladOffice: `worksheetCells` walks the cells of <sheetData> with their formula element,
// so array, shared and data-table masters are found by element, never by attribute order.
// On the save path the part is already canonical (canonical-xml.ts).
import { SPREADSHEETML_NAMESPACES } from '@gladoffice/ooxml-repair/opc'
import { attributeValue, xmlTags, type XmlTag } from '@gladoffice/platform/xml-tag'

// Transitional, Strict and the Excel 2007 beta namespace, as every package reader takes them
const SPREADSHEETML = new Set<string>(SPREADSHEETML_NAMESPACES)

export interface WorksheetFormula {
  /** where the <f> element starts and ends */
  readonly start: number
  readonly end: number
  readonly type: string | undefined
  readonly ref: string | undefined
  readonly si: string | undefined
  /** the formula text as written (references not decoded) */
  readonly text: string
}

export interface WorksheetCell {
  /** where the <c> element starts and ends */
  readonly start: number
  readonly end: number
  readonly address: string | undefined
  readonly style: string | undefined
  readonly formula: WorksheetFormula | undefined
}

/**
 * The cells of the worksheet's <sheetData> in document order, each with its formula
 * element; only real SpreadsheetML elements count, whatever the attribute order or quotes.
 * Markup the reader cannot read throws XmlUnreadable.
 */
export function* worksheetCells(xml: string): Generator<WorksheetCell> {
  let sheetData = -1
  let cell: { tag: XmlTag; formula?: WorksheetFormula } | undefined
  let formula: XmlTag | undefined
  const formulaOf = (open: XmlTag, end: number, text: string): WorksheetFormula => ({
    start: open.start,
    end,
    type: attributeValue(open, 't'),
    ref: attributeValue(open, 'ref'),
    si: attributeValue(open, 'si'),
    text,
  })
  const cellOf = (open: XmlTag, end: number, found?: WorksheetFormula): WorksheetCell => ({
    start: open.start,
    end,
    address: attributeValue(open, 'r'),
    style: attributeValue(open, 's'),
    formula: found,
  })
  for (const tag of xmlTags(xml)) {
    if (!SPREADSHEETML.has(tag.namespace ?? '')) continue
    if (tag.local === 'sheetData' && tag.depth === 1) {
      sheetData = tag.kind === 'start' && !tag.selfClosing ? tag.depth : -1
      continue
    }
    if (sheetData < 0) continue
    if (tag.local === 'c' && tag.depth === sheetData + 2) {
      if (tag.kind === 'start' && tag.selfClosing) yield cellOf(tag, tag.end)
      else if (tag.kind === 'start') cell = { tag }
      else if (cell) {
        yield cellOf(cell.tag, tag.end, cell.formula)
        cell = undefined
      }
    } else if (cell && tag.local === 'f' && tag.depth === sheetData + 3) {
      if (tag.kind === 'start' && tag.selfClosing) cell.formula = formulaOf(tag, tag.end, '')
      else if (tag.kind === 'start') formula = tag
      else if (formula) {
        cell.formula = formulaOf(formula, tag.end, xml.slice(formula.end, tag.start))
        formula = undefined
      }
    }
  }
}
