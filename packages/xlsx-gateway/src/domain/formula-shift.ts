// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { MAX_GRID_COLUMNS, MAX_GRID_ROWS } from '../shared/grid-bounds'
import { columnIndex, columnLabel } from './cell-address'
import type { StructuralOperation } from './workbook-dsl'
import {
  clampToGrid,
  sameSheetName,
  scanSheetRanges,
  type SheetReference,
} from '../glad/sheet-references'

/**
 * Rewrites A1-style references in a formula after rows/columns shift, the way
 * Excel does for structural edits: every reference to the shifted region
 * moves (absolute $ markers do NOT pin a reference against inserts/deletes —
 * they only matter for copy/fill), references into a deleted region become
 * #REF!, and ranges that partially overlap a deleted region shrink.
 *
 * Handled: plain refs (B2), absolute markers ($B$2), ranges (B2:D4), sheet
 * prefixes (Sheet1!B2, 'My Sheet'!B2 — only rewritten when the prefix names
 * the sheet the structural op targets), quoted string literals (skipped).
 * Function names like LOG10 are protected by boundary checks.
 */

export interface ShiftSpec {
  readonly axis: 'row' | 'column'
  /** 0-based first affected index */
  readonly start: number
  /** positive for inserts, negative for deletes */
  readonly delta: number
}

export function shiftSpecForOp(op: StructuralOperation): ShiftSpec | null {
  switch (op.op) {
    case 'insert_rows':
      return { axis: 'row', start: op.row - 1, delta: op.count }
    case 'delete_rows':
      return { axis: 'row', start: op.row - 1, delta: -op.count }
    case 'insert_cols':
      return { axis: 'column', start: columnIndex(op.column), delta: op.count }
    case 'delete_cols':
      return { axis: 'column', start: columnIndex(op.column), delta: -op.count }
    case 'add_sheet':
    case 'delete_sheet':
    case 'duplicate_sheet':
    case 'set_sheet_hidden':
    case 'move_sheet':
    case 'insert_cells':
    case 'delete_cells':
    case 'subtotal':
      // a range shift moves part of the axis only; the editor applies it
      return null
  }
}

/** index after the shift, or null when it falls inside a deleted region */
export function shiftIndex(index: number, spec: ShiftSpec): number | null {
  if (index < spec.start) return index
  if (spec.delta > 0) return index + spec.delta
  if (index < spec.start - spec.delta) return null
  return index + spec.delta
}

interface RefPart {
  readonly colAbs: string
  readonly col: number
  readonly rowAbs: string
  readonly row: number
}

function formatRef(part: RefPart): string {
  return `${part.colAbs}${columnLabel(part.col)}${part.rowAbs}${part.row + 1}`
}

/** A reference part after the shift, past the grid edge as well (clampToGrid decides
 *  what an address past the edge becomes); null when its cells are deleted. */
function moveRefPart(part: RefPart, spec: ShiftSpec): RefPart | null {
  const shifted = shiftIndex(spec.axis === 'row' ? part.row : part.col, spec)
  if (shifted === null) return null
  return spec.axis === 'row' ? { ...part, row: shifted } : { ...part, col: shifted }
}

/** clamp a deleted endpoint so a partially-deleted range shrinks instead of erroring */
function clampRefPart(part: RefPart, spec: ShiftSpec, side: 'start' | 'end'): RefPart {
  const clamped = side === 'start' ? spec.start : spec.start - 1
  return spec.axis === 'row' ? { ...part, row: clamped } : { ...part, col: clamped }
}

// Match unquoted Unicode sheet names as in the save path (FORMULA_REFERENCE_PATTERN).
// Guard both ends against matching part of a defined name. Keep column letters
// explicitly ASCII: /iu would also match the Kelvin sign as K.
const REF_RE =
  /(?<![\p{L}\p{N}_.\\$!])(?:(?:'((?:[^']|'')+)'|([\p{L}\p{N}_.]+))!)?(\$?)([A-Za-z]{1,3})(\$?)([0-9]{1,7})(?::(\$?)([A-Za-z]{1,3})(\$?)([0-9]{1,7}))?(?![\p{L}\p{N}_.\\(!])/gu

// Split a formula into the parts REF_RE may rewrite and the parts it must not
// touch: string literals, and a structured reference's bracketed contents.
// A column header is a NAME, not a cell — `Table1[Q1]`, `Table1[@Q1]` and
// `Table1[ Q1 ]` all name the column Q1 and must survive an insert verbatim, as
// must `[[#Headers],[Q1]]`. ONE capturing group around the whole alternation, so
// every protected run lands at an odd index of a split and the existing
// `index % 2` guard covers both kinds. One level of nesting covers [[...],[...]].
// A table may omit its name inside the table (e.g. [@Q1]). Keep an
// external workbook prefix with its sheet name so the qualifier stays intact.
const REWRITE_SKIP_RE =
  /("(?:[^"]|"")*"|(?<!['\\])\[(?:'.|[^\][']|\[(?:'.|[^\]['])*\])*\](?![\p{L}\p{N}_.]))/su

export function splitFormulaForRewrite(formula: string): string[] {
  return formula.split(REWRITE_SKIP_RE)
}

export interface FormulaShiftResult {
  readonly formula: string
  readonly changed: boolean
  readonly hasRefError: boolean
}

/**
 * @param formulaSheetMatchesOp true when the cell holding this formula lives
 *        on the sheet the structural op targets (bare refs are rewritten)
 * @param opSheetName name of the op's target sheet (matches explicit prefixes)
 */
function offsetRefPart(part: RefPart, rowDelta: number, columnDelta: number): RefPart | null {
  const row = part.rowAbs === '$' ? part.row : part.row + rowDelta
  const col = part.colAbs === '$' ? part.col : part.col + columnDelta
  if (row < 0 || row >= MAX_GRID_ROWS || col < 0 || col >= MAX_GRID_COLUMNS) return null
  return { ...part, row, col }
}

// Whole-column spans (B:D) — REF_RE only matches refs with a row component,
// so these need their own pass (fill-right must shift =SUM(B:B) to =SUM(C:C)).
// The `:` in the lookbehind stops the second column of one span (or the end
// cell of B2:D4) from starting a new match. Quoted names use '' escaping like REF_RE.
const COLUMN_SPAN_RE =
  /(?<![\p{L}\p{N}_.\\$!:])(?:(?:'((?:[^']|'')+)'|([\p{L}\p{N}_.]+))!)?(\$?)([A-Za-z]{1,3}):(\$?)([A-Za-z]{1,3})(?![\p{L}\p{N}_.\\($!:])/gu

// Whole-row spans (2:4) — the row-axis mirror of COLUMN_SPAN_RE, same
// lookbehind and '' sheet-name escaping.
const ROW_SPAN_RE =
  /(?<![\p{L}\p{N}_.\\$!:])(?:(?:'((?:[^']|'')+)'|([\p{L}\p{N}_.]+))!)?(\$?)([0-9]{1,7}):(\$?)([0-9]{1,7})(?![\p{L}\p{N}_.\\($!:])/gu

/**
 * Rewrites A1-style references for COPY/FILL semantics (Excel's fill handle):
 * relative axes shift by the cell's offset from its source cell, `$`-anchored
 * axes stay pinned, and references pushed off the grid become #REF!.
 * Sheet-qualified refs shift too (as in Excel), string literals are skipped,
 * and whole-row spans (3:5) shift on fill-down while whole-column spans
 * shift on fill-right ($ pins either axis; off-grid becomes #REF!).
 */
export function offsetFormulaRefs(formula: string, rowDelta: number, columnDelta: number): string {
  if (rowDelta === 0 && columnDelta === 0) return formula
  const segments = splitFormulaForRewrite(formula)
  const rewritten = segments.map((segment, index) => {
    if (index % 2 === 1) return segment
    let out = segment.replace(
      REF_RE,
      (match, quoted, bare, aAbsC, aCol, aAbsR, aRow, bAbsC, bCol, bAbsR, bRow) => {
        const prefix = quoted !== undefined ? `'${quoted}'!` : bare !== undefined ? `${bare}!` : ''
        const first = offsetRefPart(
          {
            colAbs: aAbsC as string,
            col: columnIndex(aCol as string),
            rowAbs: aAbsR as string,
            row: Number(aRow) - 1,
          },
          rowDelta,
          columnDelta,
        )
        if (bCol === undefined) {
          return first ? `${prefix}${formatRef(first)}` : `${prefix}#REF!`
        }
        const second = offsetRefPart(
          {
            colAbs: bAbsC as string,
            col: columnIndex(bCol as string),
            rowAbs: bAbsR as string,
            row: Number(bRow) - 1,
          },
          rowDelta,
          columnDelta,
        )
        if (!first || !second) return `${prefix}#REF!`
        return `${prefix}${formatRef(first)}:${formatRef(second)}`
      },
    )
    if (columnDelta !== 0) {
      out = out.replace(COLUMN_SPAN_RE, (match, quoted, bare, aAbs, aCol, bAbs, bCol) => {
        const prefix = quoted !== undefined ? `'${quoted}'!` : bare !== undefined ? `${bare}!` : ''
        // Returns the full component including its anchor ("$B" stays "$B").
        const shift = (abs: string, letters: string): string | null => {
          if (abs === '$') return `$${letters.toUpperCase()}`
          const shifted = columnIndex(letters) + columnDelta
          return shifted < 0 || shifted >= MAX_GRID_COLUMNS ? null : columnLabel(shifted)
        }
        const first = shift(aAbs as string, aCol as string)
        const second = shift(bAbs as string, bCol as string)
        if (first === null || second === null) return `${prefix}#REF!`
        return `${prefix}${first}:${second}`
      })
    }
    // Whole-row spans (2:4): the row-axis mirror of the column pass above
    // (fill-down must shift =SUM(2:4) to =SUM(3:5), like =SUM(B:B) → =SUM(C:C)
    // on fill-right). REF_RE needs a column component, so without this pass
    // whole-row refs silently stay stale on copy/fill.
    if (rowDelta !== 0) {
      out = out.replace(ROW_SPAN_RE, (match, quoted, bare, aAbs, aRow, bAbs, bRow) => {
        const prefix = quoted !== undefined ? `'${quoted}'!` : bare !== undefined ? `${bare}!` : ''
        // Returns the full component including its anchor ("$2" stays "$2").
        const shift = (abs: string, digits: string): string | null => {
          if (abs === '$') return `$${digits}`
          const shifted = Number(digits) - 1 + rowDelta
          return shifted < 0 || shifted >= MAX_GRID_ROWS ? null : String(shifted + 1)
        }
        const first = shift(aAbs as string, aRow as string)
        const second = shift(bAbs as string, bRow as string)
        if (first === null || second === null) return `${prefix}#REF!`
        return `${prefix}${first}:${second}`
      })
    }
    return out
  })
  return rewritten.join('')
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
