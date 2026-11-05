// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { columnIndex } from '@gladoffice/xlsx-gateway/domain/cell-address'
import {
  shiftFormulaText,
  StructuralShiftError,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import { isSheetRemoved } from './edit-journal'
import type { LazyWorkbookState } from './univer-state'

/**
 * The save rewrites every formula across a row/column deletion and fails
 * closed when a reference lands fully inside the deleted span (the rewrite
 * cannot produce #REF! yet) — which used to surface only at ⌘S, after the
 * apply had reported success and the canvas showed the deletion. Run the
 * exact same rewrite (shiftFormulaText) over the known formula texts at
 * apply time and fail the batch loud instead, workbook untouched.
 *
 * Best-effort by design: prior structural session ops shift the file texts'
 * coordinates (the save replays ops in sequence; this check does not), and a
 * truncated or still-indexing formula index leaves texts unknown — those
 * cases return null and keep today's save-time guard as the backstop.
 */
type DeleteSpanOp =
  | { op: 'delete_rows'; sheetId: string; row: number; count: number }
  | { op: 'delete_cols'; sheetId: string; column: string; count: number }

function deleteSpanSpec(
  state: LazyWorkbookState,
  sheetNameOf: (sheetId: string) => string | undefined,
  operation: DeleteSpanOp,
): {
  axis: 'row' | 'column'
  shift: { boundary: number; delta: number; deleted: { start: number; end: number } }
  deletedSheetName: string
} {
  const axis = operation.op === 'delete_cols' ? ('column' as const) : ('row' as const)
  const index = operation.op === 'delete_cols' ? columnIndex(operation.column) : operation.row - 1
  return {
    axis,
    shift: {
      boundary: index,
      delta: -operation.count,
      deleted: { start: index, end: index + operation.count - 1 },
    },
    deletedSheetName:
      state.file.sheets.find((sheet) => sheet.id === operation.sheetId)?.name ??
      sheetNameOf(operation.sheetId) ??
      '',
  }
}

/// True for a cell inside the deleted span of the edited sheet: the save drops
/// such cells before it rewrites formulas, so their own references never matter.
function insideDeletedSpan(
  spec: ReturnType<typeof deleteSpanSpec>,
  onEditedSheet: boolean,
  row: number,
  column: number,
): boolean {
  if (!onEditedSheet) return false
  const position = spec.axis === 'row' ? row : column
  return position >= spec.shift.deleted.start && position <= spec.shift.deleted.end
}

function deletedSpanTextError(
  texts: readonly string[],
  spec: ReturnType<typeof deleteSpanSpec>,
  qualifiedOnly: boolean,
): string | null {
  for (const text of texts) {
    try {
      shiftFormulaText(text, spec.deletedSheetName, spec.shift, spec.axis, qualifiedOnly)
    } catch (error) {
      if (error instanceof StructuralShiftError) {
        const span = spec.axis === 'column' ? 'columns' : 'rows'
        return (
          `A formula (${text.length > 80 ? `${text.slice(0, 80)}…` : text}) references only the ` +
          `deleted ${span} — the save cannot rewrite it to #REF! yet, so the deletion would ` +
          'fail there. Update or remove such formulas first (find_cells locates them), then retry.'
        )
      }
      throw error
    }
  }
  return null
}

export async function structuralDeleteFormulaError(
  state: LazyWorkbookState,
  workbook: { getSheets(): { getSheetId(): string; getSheetName(): string }[] },
  operation: DeleteSpanOp,
): Promise<string | null> {
  if ([...state.editJournal.structuralOps.values()].some((ops) => ops.length > 0)) return null
  const sheets = workbook.getSheets()
  const spec = deleteSpanSpec(
    state,
    (id) => sheets.find((sheet) => sheet.getSheetId() === id)?.getSheetName(),
    operation,
  )
  const fileSheetIds = new Set(state.file.sheets.map((sheet) => sheet.id))
  for (const sheet of sheets) {
    const sheetId = sheet.getSheetId()
    if (isSheetRemoved(state.editJournal, sheetId)) continue
    const edited = sheetId === operation.sheetId
    const journalCells = state.editJournal.cells.get(sheetId)
    const texts: string[] = []
    if (journalCells) {
      for (const entry of journalCells.values()) {
        if (entry.formula && !insideDeletedSpan(spec, edited, entry.row, entry.column))
          texts.push(entry.formula)
      }
    }
    if (fileSheetIds.has(sheetId)) {
      let result
      try {
        result = await window.desktopApi.readWorkbookFormulas({
          sessionId: state.file.sessionId,
          sheetId,
        })
      } catch {
        return null
      }
      if (result.truncated || !result.indexingComplete) return null
      for (const cell of result.cells) {
        if (!cell.formula || insideDeletedSpan(spec, edited, cell.row, cell.column)) continue
        // Only a CONTENT overwrite supersedes the file's formula text — a
        // style-only journal entry leaves the formula in force.
        const entry = journalCells?.get(`${cell.row}:${cell.column}`)
        if (entry && (entry.hasValue || entry.formula)) continue
        texts.push(cell.formula)
      }
    }
    // Formulas on other sheets only shift through explicit qualifiers —
    // the same split the save applies.
    const error = deletedSpanTextError(texts, spec, !edited)
    if (error) return error
  }
  return null
}

/**
 * Synchronous variant for the UI's BeforeCommandExecute delete gate. In
 * full-load mode the model holds every live formula, so the scan is exact;
 * on streamed workbooks only the harvested formula index and the journal
 * are available synchronously — best-effort, with the save-time guard as
 * the backstop either way.
 */
export function structuralDeleteFormulaErrorSync(
  state: LazyWorkbookState,
  workbook: {
    getSheets(): {
      getSheetId(): string
      getSheetName(): string
      getMaxRows(): number
      getMaxColumns(): number
      getRange(
        row: number,
        column: number,
        rows: number,
        columns: number,
      ): { getFormulas(): string[][] }
    }[]
  },
  operation: DeleteSpanOp,
): string | null {
  // Session structural ops only invalidate the STREAMED path's texts (the
  // harvested index is in file coordinates); the full-load model already
  // reflects them, so formulaMode keeps checking.
  const structuralShifted = [...state.editJournal.structuralOps.values()].some(
    (ops) => ops.length > 0,
  )
  if (!state.formulaMode && structuralShifted) return null
  const sheets = workbook.getSheets()
  const spec = deleteSpanSpec(
    state,
    (id) => sheets.find((sheet) => sheet.getSheetId() === id)?.getSheetName(),
    operation,
  )
  for (const sheet of sheets) {
    const sheetId = sheet.getSheetId()
    if (isSheetRemoved(state.editJournal, sheetId)) continue
    const edited = sheetId === operation.sheetId
    const texts: string[] = []
    if (state.formulaMode) {
      // the live model already reflects every session edit
      const formulas = sheet.getRange(0, 0, sheet.getMaxRows(), sheet.getMaxColumns()).getFormulas()
      formulas.forEach((cells, row) =>
        cells.forEach((formula, column) => {
          if (formula && !insideDeletedSpan(spec, edited, row, column)) texts.push(formula)
        }),
      )
    } else {
      const journalCells = state.editJournal.cells.get(sheetId)
      if (journalCells) {
        for (const entry of journalCells.values()) {
          if (entry.formula && !insideDeletedSpan(spec, edited, entry.row, entry.column))
            texts.push(entry.formula)
        }
      }
      const harvested = state.formulaText.get(sheetId)
      if (harvested) {
        for (const [key, text] of harvested) {
          const entry = journalCells?.get(key)
          if (entry && (entry.hasValue || entry.formula)) continue
          const [row = -1, column = -1] = key.split(':').map(Number)
          if (insideDeletedSpan(spec, edited, row, column)) continue
          texts.push(text)
        }
      }
    }
    const error = deletedSpanTextError(texts, spec, !edited)
    if (error) return error
  }
  return null
}
