// SPDX-License-Identifier: Apache-2.0
// What an inserted or deleted row or column does to the references of a formula, for the DSL's
// replay; src/domain/formula-shift.ts hands its calls here.
import { columnIndex, columnLabel } from '../domain/cell-address'
import {
  clampRefPart,
  formatRef,
  shiftIndex,
  shiftSpecForOp,
  type FormulaShiftResult,
  type RefPart,
  type ShiftSpec,
} from '../domain/formula-shift'
import type { StructuralOperation } from './workbook-dsl'
import {
  clampToGrid,
  sameSheetName,
  scanSheetRanges,
  type SheetReference,
} from './sheet-references'

/** A reference part after the shift, past the grid edge as well (clampToGrid decides
 *  what an address past the edge becomes); null when its cells are deleted. */
function moveRefPart(part: RefPart, spec: ShiftSpec): RefPart | null {
  const shifted = shiftIndex(spec.axis === 'row' ? part.row : part.col, spec)
  if (shifted === null) return null
  return spec.axis === 'row' ? { ...part, row: shifted } : { ...part, col: shifted }
}

export function shiftFormulaRefs(
  formula: string,
  op: StructuralOperation,
  formulaSheetMatchesOp: boolean,
  opSheetName: string,
): FormulaShiftResult {
  const spec = shiftSpecForOp(op)
  if (!spec) return { formula, changed: false, hasRefError: false }

  let changed = false
  let hasRefError = false
  // the gateway's one sheet-reference reader: string literals, structured references,
  // other workbooks ([1]Data!A1) and 3-D spans are never shifted
  const applies = (reference: SheetReference): boolean => {
    if (reference.address === '') return false
    const qualifier = reference.qualifier
    return qualifier === undefined
      ? formulaSheetMatchesOp
      : qualifier.last === undefined && sameSheetName(qualifier.first, opSheetName)
  }
  const prefixOf = (reference: SheetReference) =>
    reference.qualifier === undefined ? '' : `${reference.qualifier.text}!`
  let rewritten = ''
  let at = 0
  // Data!A1:Data!A10 (spaces around the ':' allowed) is one range: it shrinks as one
  for (const { first, second, separator, start, end } of scanSheetRanges(formula)) {
    if (!applies(first)) continue
    const shifted = shiftAddress(
      second === undefined ? first.address : `${first.address}:${second.address}`,
      spec,
    )
    let text: string
    if (shifted === null) {
      hasRefError = true
      text = `${prefixOf(first)}#REF!`
    } else if (second !== undefined) {
      const [from, to] = shifted.split(':')
      text = `${prefixOf(first)}${from}${separator}${prefixOf(second)}${to}`
    } else {
      text = prefixOf(first) + shifted
    }
    if (shifted === null || text !== formula.slice(start, end)) changed = true
    rewritten += formula.slice(at, start) + text
    at = end
  }
  rewritten += formula.slice(at)
  return { formula: rewritten, changed, hasRefError }
}

/**
 * One address (cell, range, whole columns or whole rows) after the shift; null for #REF!
 * (a reference wholly deleted or pushed off the grid). A range that partly overlaps a
 * deleted region shrinks.
 */
export function shiftAddress(address: string, spec: ShiftSpec): string | null {
  const ends = address.toUpperCase().split(':')
  const parts = ends.map((end): RefPart | undefined => {
    const match = /^(\$?)([A-Z]{0,3})(\$?)([0-9]*)$/.exec(end)
    if (!match) return undefined
    // a whole-row end ($2) carries its anchor in the first group
    const rowOnly = !match[2]
    return {
      colAbs: rowOnly ? '' : (match[1] ?? ''),
      col: match[2] ? columnIndex(match[2]) : 0,
      rowAbs: rowOnly ? match[1] || match[3] || '' : (match[3] ?? ''),
      row: match[4] ? Number(match[4]) - 1 : 0,
    }
  })
  const columnsOnly = /^\$?[A-Z]+$/.test(ends[0] ?? '')
  const rowsOnly = /^\$?[0-9]+$/.test(ends[0] ?? '')
  // whole columns never move on a row shift, whole rows never on a column shift
  if ((columnsOnly && spec.axis === 'row') || (rowsOnly && spec.axis === 'column')) {
    return address
  }
  const format = (part: RefPart): string =>
    columnsOnly
      ? `${part.colAbs}${columnLabel(part.col)}`
      : rowsOnly
        ? `${part.rowAbs}${part.row + 1}`
        : formatRef(part)
  let [first, second] = parts
  if (!first || parts.some((part) => part === undefined)) return address
  // A10:A5 is A5:A10: the near end first, so a shrink keeps the cells it covered
  if (second !== undefined) {
    const rows = first.row <= second.row ? [first, second] : [second, first]
    const columns = first.col <= second.col ? [first, second] : [second, first]
    first = {
      colAbs: columns[0]!.colAbs,
      col: columns[0]!.col,
      rowAbs: rows[0]!.rowAbs,
      row: rows[0]!.row,
    }
    second = {
      colAbs: columns[1]!.colAbs,
      col: columns[1]!.col,
      rowAbs: rows[1]!.rowAbs,
      row: rows[1]!.row,
    }
  }
  // shifted without a bound, then the one grid-edge rule (clampToGrid)
  let shiftedFirst = moveRefPart(first, spec)
  if (second === undefined) {
    return shiftedFirst === null ? null : clampToGrid(format(shiftedFirst))
  }
  let shiftedSecond = moveRefPart(second, spec)
  if (!shiftedFirst && !shiftedSecond) return null
  shiftedFirst ??= clampRefPart(first, spec, 'start')
  shiftedSecond ??= clampRefPart(second, spec, 'end')
  return clampToGrid(`${format(shiftedFirst)}:${format(shiftedSecond)}`)
}

export function transposeRef(part: RefPart, source: { row: number; column: number }): RefPart {
  return {
    ...part,
    row: source.row + part.col - source.column,
    col: source.column + part.row - source.row,
  }
}
