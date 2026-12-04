// SPDX-License-Identifier: Apache-2.0
// The formula cells whose result a save may have changed (docs/spec/editors/spreadsheet.md,
// Formula results in the saved file: what the save cannot compute it does not guess). Read
// from the formulas' text: a formula reading a changed cell, directly or through other
// formulas (an array formula's whole range included), has changed; one whose references
// cannot be traced (a defined name, a table, INDIRECT, OFFSET, another workbook, a 3D or
// unknown-sheet reference) counts as reading every change.
import {
  cellKey,
  containsUnresolvedNames,
  parseFormulaReferences,
} from '../renderer/formula-closure'
import type { WorkbookSaveRequest } from '../shared/desktop-api'

const LAST_ROW = 1_048_575
const LAST_COLUMN = 16_383
/** references wider than this many columns are checked against every change */
const BUCKET_SPAN = 64
const DYNAMIC = /\b(?:INDIRECT|OFFSET)\s*\(/i

interface Rect {
  readonly startRow: number
  readonly endRow: number
  readonly startColumn: number
  readonly endColumn: number
}

/** What a save changed: cell areas by sheet name, or 'all' when it cannot say. */
export type ChangedArea = Rect & { readonly sheet: string }
export type ChangedCells = 'all' | readonly ChangedArea[]

interface SheetFormulas {
  readonly name: string
  readonly formulas: readonly {
    readonly row: number
    readonly column: number
    readonly formula?: string | undefined
    readonly arrayRef?: string | undefined
  }[]
}

interface Node {
  readonly sheet: string
  readonly key: number
  readonly own: Rect
}

const overlaps = (a: Rect, b: Rect) =>
  a.startRow <= b.endRow &&
  b.startRow <= a.endRow &&
  a.startColumn <= b.endColumn &&
  b.startColumn <= a.endColumn

function rangeRect(ref: string | undefined, row: number, column: number): Rect {
  const cell = { startRow: row, endRow: row, startColumn: column, endColumn: column }
  if (!ref) return cell
  const token = parseFormulaReferences(ref)[0]?.token
  if (!token || token.startRow === null || token.startColumn === null) return cell
  return {
    startRow: token.startRow,
    endRow: token.endRow ?? token.startRow,
    startColumn: token.startColumn,
    endColumn: token.endColumn ?? token.startColumn,
  }
}

/** Per sheet name, the keys (`cellKey`) of the formula cells whose result may have changed. */
export function staleFormulaCells(
  sheets: readonly SheetFormulas[],
  changed: ChangedCells,
): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>()
  const mark = (node: Node) => {
    let keys = out.get(node.sheet)
    if (!keys) out.set(node.sheet, (keys = new Set()))
    if (keys.has(node.key)) return false
    keys.add(node.key)
    return true
  }
  const nodes: Node[] = []
  for (const sheet of sheets)
    for (const cell of sheet.formulas)
      nodes.push({
        sheet: sheet.name.toLowerCase(),
        key: cellKey(cell.row, cell.column),
        own: rangeRect(cell.arrayRef, cell.row, cell.column),
      })
  if (changed === 'all') {
    for (const node of nodes) mark(node)
    return rename(out, sheets)
  }
  if (changed.length === 0) return out
  // per sheet: references by column (narrow ones), and the wide ones
  const narrow = new Map<string, Map<number, { rect: Rect; node: Node }[]>>()
  const wide = new Map<string, { rect: Rect; node: Node }[]>()
  const queue: { sheet: string; rect: Rect }[] = changed.map(({ sheet, ...rect }) => ({
    sheet: sheet.toLowerCase(),
    rect,
  }))
  const byName = new Set(sheets.map((sheet) => sheet.name.toLowerCase()))
  let index = 0
  for (const sheet of sheets) {
    for (const cell of sheet.formulas) {
      const node = nodes[index++]!
      const formula = cell.formula ?? ''
      const references = parseFormulaReferences(formula)
      const targets = references.map((reference) =>
        reference.qualifier === undefined
          ? node.sheet
          : (reference.qualifier.startsWith("'")
              ? reference.qualifier.slice(1, -1).replaceAll("''", "'")
              : reference.qualifier
            ).toLowerCase(),
      )
      if (
        DYNAMIC.test(formula) ||
        containsUnresolvedNames(formula) ||
        targets.some((target) => !byName.has(target))
      ) {
        if (mark(node)) queue.push({ sheet: node.sheet, rect: node.own })
        continue
      }
      references.forEach((reference, at) => {
        const rect = {
          startRow: reference.token.startRow ?? 0,
          endRow: reference.token.endRow ?? LAST_ROW,
          startColumn: reference.token.startColumn ?? 0,
          endColumn: reference.token.endColumn ?? LAST_COLUMN,
        }
        const target = targets[at]!
        if (rect.endColumn - rect.startColumn >= BUCKET_SPAN) {
          if (!wide.has(target)) wide.set(target, [])
          wide.get(target)!.push({ rect, node })
          return
        }
        if (!narrow.has(target)) narrow.set(target, new Map())
        const columns = narrow.get(target)!
        for (let column = rect.startColumn; column <= rect.endColumn; column += 1) {
          if (!columns.has(column)) columns.set(column, [])
          columns.get(column)!.push({ rect, node })
        }
      })
    }
  }
  // an edited formula cell has changed itself
  for (const node of nodes)
    if (changed.some((rect) => rect.sheet.toLowerCase() === node.sheet && overlaps(rect, node.own)))
      if (mark(node)) queue.push({ sheet: node.sheet, rect: node.own })
  while (queue.length > 0) {
    const { sheet, rect } = queue.pop()!
    const columns = narrow.get(sheet)
    const candidates = [...(wide.get(sheet) ?? [])]
    if (columns) {
      if (rect.endColumn - rect.startColumn >= BUCKET_SPAN) {
        for (const list of columns.values()) candidates.push(...list)
      } else {
        for (let column = rect.startColumn; column <= rect.endColumn; column += 1)
          candidates.push(...(columns.get(column) ?? []))
      }
    }
    for (const candidate of candidates)
      if (overlaps(candidate.rect, rect) && mark(candidate.node))
        queue.push({ sheet: candidate.node.sheet, rect: candidate.node.own })
  }
  return rename(out, sheets)
}

/**
 * What a save request changes: the cells its value edits and fills write, or 'all' for
 * anything else that can change a result (rows, columns or sheets moved, names, tables,
 * pivots, filters, links) and for a sheet it cannot name.
 */
export function changedCells(
  request: WorkbookSaveRequest,
  sheetName: (sheetId: string) => string | undefined,
): ChangedCells {
  if (
    request.structuralOps.length > 0 ||
    request.sheetOps.length > 0 ||
    request.definedNamesState !== null ||
    request.tableAdditions.length > 0 ||
    request.pivotAdditions.length > 0 ||
    request.pivotRefreshUpdates.length > 0 ||
    request.pivotCacheRefreshPaths.length > 0 ||
    request.filterStates.length > 0 ||
    request.hyperlinkEdits.length > 0
  )
    return 'all'
  const out: ChangedArea[] = []
  for (const edit of request.edits) {
    if (!edit.writeValue) continue
    const sheet = sheetName(edit.sheetId)
    if (sheet === undefined) return 'all'
    out.push({
      sheet,
      startRow: edit.row,
      endRow: edit.row,
      startColumn: edit.column,
      endColumn: edit.column,
    })
  }
  for (const fill of request.bulkConstantFills ?? []) {
    const sheet = sheetName(fill.sheetId)
    if (sheet === undefined) return 'all'
    const { startRow, endRow, startColumn, endColumn } = fill
    out.push({ sheet, startRow, endRow, startColumn, endColumn })
  }
  return out
}

/** The result keyed by each sheet's own name rather than its lower case. */
function rename(
  found: Map<string, Set<number>>,
  sheets: readonly SheetFormulas[],
): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>()
  for (const sheet of sheets) {
    const keys = found.get(sheet.name.toLowerCase())
    if (keys?.size) out.set(sheet.name, keys)
  }
  return out
}
