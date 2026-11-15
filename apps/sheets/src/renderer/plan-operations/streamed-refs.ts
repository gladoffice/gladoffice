// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** Streamed-workbook formula precedents, pin budgets and formula-cost sheets (plan-operations.ts). */
import { parseAddress } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { WorkbookOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { offsetFormulaRefs } from '@gladoffice/xlsx-gateway/domain/formula-shift'
import { qualifierMatches } from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import { parseFormulaReferences, cellKey } from '../formula-closure'
import { quadraticFormulaError, type FormulaCostSheet } from '../formula-cost'
import { type LazyWorkbookState, CLOSURE_MAX_CELLS } from '../univer-state'

export interface StreamedRefSheet {
  readonly id: string
  /** current display name (session renames included) */
  readonly name: string
  /** data extent, clamping whole-axis refs; undefined for sheets added this
   * session — those live fully in the grid and are always safe to reference */
  readonly fileExtent?: { readonly rows: number; readonly columns: number } | undefined
}

/** Current sheet list with file extents for the streamed-formula collector.
 * Session-added sheets carry no extent — they live fully in the grid. */
export function streamedRefSheetList(
  state: LazyWorkbookState,
  workbook: { getSheets(): { getSheetId(): string; getSheetName(): string }[] },
): StreamedRefSheet[] {
  return workbook.getSheets().map((sheet) => {
    const meta = state.file.sheets.find((candidate) => candidate.id === sheet.getSheetId())
    return {
      id: sheet.getSheetId(),
      name: sheet.getSheetName(),
      ...(meta ? { fileExtent: { rows: meta.rowCount, columns: meta.columnCount } } : {}),
    }
  })
}

/** Excel sheet references are case-insensitive; mirror computeFormulaClosure's
 * exact-then-lowercased resolution so a case-variant spelling still collects
 * its precedents instead of silently skipping the pin (and the budget). */
function resolveQualifiedSheet(
  qualifier: string,
  sheets: readonly StreamedRefSheet[],
): StreamedRefSheet | undefined {
  const exact = sheets.find((sheet) => qualifierMatches(qualifier, sheet.name))
  if (exact) return exact
  const unquoted = (
    qualifier.startsWith("'") ? qualifier.slice(1, -1).replaceAll("''", "'") : qualifier
  ).toLowerCase()
  return sheets.find((sheet) => sheet.name.toLowerCase() === unquoted)
}

/**
 * File-sheet cells a formula reads, added to `out` (per sheet id, cellKey
 * sets in screen coordinates). On a streamed workbook Univer's grid only
 * holds the streamed-in viewport of each file sheet, so before such a
 * formula is written, the apply path loads & PINS these cells into the
 * engine (pinStreamedPrecedents) — the formula then computes correctly and
 * survives viewport eviction, exactly like closure-mode formulas. Whole-axis
 * refs clamp to the sheet's data extent (cells past it are empty in the
 * file); refs to session-added sheets and cells already pinned are skipped.
 * Collection stops just past the session budget — the batch gets rejected
 * then (streamedPinBudgetError), so unbounded key sets are never built.
 */
export function collectStreamedFormulaPrecedents(
  formula: string,
  hostSheetId: string,
  sheets: readonly StreamedRefSheet[],
  out: Map<string, Set<number>>,
  alreadyPinned?: ReadonlyMap<string, ReadonlyMap<string, unknown>>,
): void {
  let total = 0
  for (const cells of out.values()) total += cells.size
  for (const reference of parseFormulaReferences(formula)) {
    const target =
      reference.qualifier === undefined
        ? sheets.find((sheet) => sheet.id === hostSheetId)
        : resolveQualifiedSheet(reference.qualifier, sheets)
    if (!target?.fileExtent) continue
    const { token } = reference
    const lastRow = target.fileExtent.rows - 1
    const lastColumn = target.fileExtent.columns - 1
    const startRow = Math.max(token.startRow ?? 0, 0)
    const endRow = Math.min(token.endRow ?? lastRow, lastRow)
    const startColumn = Math.max(token.startColumn ?? 0, 0)
    const endColumn = Math.min(token.endColumn ?? lastColumn, lastColumn)
    if (endRow < startRow || endColumn < startColumn) continue
    const pinned = alreadyPinned?.get(target.id)
    let cells = out.get(target.id)
    for (let row = startRow; row <= endRow; row += 1) {
      for (let column = startColumn; column <= endColumn; column += 1) {
        if (total > CLOSURE_MAX_CELLS) return
        if (pinned?.has(`${row}:${column}`)) continue
        const key = cellKey(row, column)
        if (cells?.has(key)) continue
        if (!cells) {
          cells = new Set()
          out.set(target.id, cells)
        }
        cells.add(key)
        total += 1
      }
    }
  }
}

/**
 * Whether an unfiltered streamed copy can carry its source formulas live at
 * the target. `carried` maps 'row:col' (source screen coordinates) to the
 * harvested formula text; the copy shifts every text by one uniform block
 * delta, so guards run per distinct text. Same discipline as any streamed
 * formula write — quadratic-cost formulas and reference sets past the shared
 * session pin budget refuse, and the caller falls back to the frozen-values
 * copy with a notice instead of failing the batch. References inside the
 * copy's own write rectangle are pinned like any other precedent: the copied
 * cells are plain journal cells otherwise, and viewport eviction would wipe
 * the ones outside the current window, leaving in-block formulas computing
 * against blanks while still looking live.
 */
export function carryCopyFormulasPlan(
  state: LazyWorkbookState,
  workbook: { getSheets(): { getSheetId(): string; getSheetName(): string }[] },
  targetSheetId: string,
  targetSheetName: string,
  carried: ReadonlyMap<string, string>,
  rowDelta: number,
  columnDelta: number,
): { ok: true; needs: Map<string, Set<number>> } | { ok: false; reason: string } {
  const offsetTexts = new Set<string>()
  for (const text of carried.values()) {
    offsetTexts.add(offsetFormulaRefs(text, rowDelta, columnDelta))
  }
  const costSheets = lazyFormulaCostSheets(state)
  for (const text of offsetTexts) {
    if (quadraticFormulaError(text, targetSheetName, costSheets) !== null) {
      return {
        ok: false,
        reason:
          'a copied formula would be too expensive to evaluate live ' +
          '(criteria/lookup function over a large range)',
      }
    }
  }
  const needs = new Map<string, Set<number>>()
  const refSheets = streamedRefSheetList(state, workbook)
  for (const text of offsetTexts) {
    collectStreamedFormulaPrecedents(text, targetSheetId, refSheets, needs, state.closure.pinned)
  }
  if (streamedPinBudgetError(state, needs) !== null) {
    return {
      ok: false,
      reason:
        'their references exceed the live-formula session budget. Copy a smaller block, ' +
        'or rebuild the formulas that must stay live with fill_range/set_formula',
    }
  }
  return { ok: true, needs }
}

/**
 * Session budget check for on-demand precedent pinning, shared with closure
 * mode's own budget (CLOSURE_MAX_CELLS): beyond it the engine cannot hold
 * the referenced data, so the batch fails closed with alternatives instead
 * of letting the formulas display silently wrong results.
 */
export function streamedPinBudgetError(
  state: LazyWorkbookState,
  needs: ReadonlyMap<string, ReadonlySet<number>>,
): string | null {
  let needed = 0
  for (const cells of needs.values()) needed += cells.size
  if (needed === 0) return null
  let pinnedCount = 0
  for (const pinned of state.closure.pinned.values()) pinnedCount += pinned.size
  if (pinnedCount + needed <= CLOSURE_MAX_CELLS) return null
  return (
    'This workbook is too large for a full load — formulas stay live here by loading the file cells they reference ' +
    `into the engine, within a session budget of ${CLOSURE_MAX_CELLS.toLocaleString('en-US')} cells. This batch's formulas need ` +
    `~${needed.toLocaleString('en-US')} more cells (${pinnedCount.toLocaleString('en-US')} already loaded) and exceed it. ` +
    'For statistics over bigger ranges use aggregate_range and write the result as a static value; to extract matching ' +
    'rows use copy_range filterColumn/filterValues (static values, reads the real file data). Formulas referencing only ' +
    'sheets added this session are always fine.'
  )
}

/** Every formula a batch would write: set_formula plus "="-strings in set_range. */
export function* formulaOperations(
  operations: readonly WorkbookOperation[],
): Generator<{ sheetId: string; formula: string }> {
  for (const operation of operations) {
    if (operation.op === 'set_formula') {
      yield { sheetId: operation.sheetId, formula: operation.formula }
    } else if (operation.op === 'set_range') {
      for (const row of operation.values) {
        for (const value of row) {
          if (typeof value === 'string' && value.startsWith('=')) {
            yield { sheetId: operation.sheetId, formula: value }
          }
        }
      }
    }
  }
}

export function lazyFormulaCostSheets(state: LazyWorkbookState): FormulaCostSheet[] {
  return state.file.sheets.map((sheet) => ({
    name: sheet.name,
    rows: sheet.rowCount,
    columns: sheet.columnCount,
  }))
}

/** Demo sheets carry no extent metadata; derive it from the populated cells. */
export function demoFormulaCostSheets(
  sheets: readonly { name: string; cells: Readonly<Record<string, unknown>> }[],
): FormulaCostSheet[] {
  return sheets.map((sheet) => {
    let rows = 1
    let columns = 1
    for (const address of Object.keys(sheet.cells)) {
      const cell = parseAddress(address)
      rows = Math.max(rows, cell.row + 1)
      columns = Math.max(columns, cell.column + 1)
    }
    return { name: sheet.name, rows, columns }
  })
}
