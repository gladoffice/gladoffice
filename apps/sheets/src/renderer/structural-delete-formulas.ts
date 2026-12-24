// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { columnIndex, formatAddress } from '@gladoffice/xlsx-gateway/domain/cell-address'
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

/// Why the deletion is refused: the cell whose formula it would break, and the reason for the model.
export interface DeleteSpanError {
  readonly cell: string
  readonly message: string
}

interface FormulaAt {
  readonly text: string
  readonly row: number
  readonly column: number
}

interface Lines {
  readonly start: number
  readonly end: number
}

interface DeleteSheet {
  getSheetId(): string
  getSheetName(): string
  getSheet?(): { getRowFiltered(row: number): boolean }
}

/// The lines that go, the last ones first, as they are removed and as the save replays them:
/// the rows a filter hides stay.
function deletedLines(all: Lines, stays: (line: number) => boolean): Lines[] {
  const runs: { start: number; end: number }[] = []
  for (let line = all.end; line >= all.start; line -= 1) {
    if (stays(line)) continue
    const run = runs.at(-1)
    if (run?.start === line + 1) run.start = line
    else runs.push({ start: line, end: line })
  }
  return runs
}

function deleteSpanSpec(
  state: LazyWorkbookState,
  sheets: readonly DeleteSheet[],
  operation: DeleteSpanOp,
): {
  axis: 'row' | 'column'
  runs: readonly Lines[]
  deletedSheetName: string
} {
  const sheet = sheets.find((candidate) => candidate.getSheetId() === operation.sheetId)
  const grid = sheet?.getSheet?.()
  const axis = operation.op === 'delete_cols' ? ('column' as const) : ('row' as const)
  const index = operation.op === 'delete_cols' ? columnIndex(operation.column) : operation.row - 1
  return {
    axis,
    runs: deletedLines(
      { start: index, end: index + operation.count - 1 },
      (line) => axis === 'row' && grid?.getRowFiltered(line) === true,
    ),
    deletedSheetName:
      state.file.sheets.find((sheet) => sheet.id === operation.sheetId)?.name ??
      sheet?.getSheetName() ??
      '',
  }
}

/// The first formula left with a reference to deleted lines only. A cell that goes with its own
/// line, or went with a run before it, does not count: the save drops it before the rewrite.
function deletedSpanError(
  formulas: readonly FormulaAt[],
  spec: ReturnType<typeof deleteSpanSpec>,
  onEditedSheet: boolean,
  sheetName: string,
): DeleteSpanError | null {
  const last = spec.runs[0]?.end ?? -1
  // most lines lie outside the span: they skip the search, as a filter can leave thousands of runs
  const runOf = (line: number) =>
    line > last ? -1 : spec.runs.findIndex((run) => line >= run.start && line <= run.end)
  for (const { text, row, column } of formulas) {
    const own = onEditedSheet ? runOf(spec.axis === 'row' ? row : column) : -1
    // of several runs only one that holds a row the text names can take a whole reference
    const candidates =
      spec.runs.length > 1
        ? (text.match(/\d+/g) ?? []).map((line) => runOf(Number(line) - 1))
        : spec.runs.map((_, index) => index)
    for (const index of candidates) {
      if (index < 0 || (own >= 0 && own <= index)) continue
      const deleted = spec.runs[index]!
      const shift = { boundary: deleted.start, delta: deleted.start - deleted.end - 1, deleted }
      try {
        shiftFormulaText(text, spec.deletedSheetName, shift, spec.axis, !onEditedSheet)
      } catch (error) {
        if (!(error instanceof StructuralShiftError)) throw error
        const span = spec.axis === 'column' ? 'columns' : 'rows'
        const cell = `${sheetName}!${formatAddress(row, column)}`
        return {
          cell,
          message:
            `The formula in ${cell} (${text.length > 80 ? `${text.slice(0, 80)}…` : text}) references only ` +
            `the deleted ${span} — the save cannot rewrite it to #REF! yet, so the deletion would ` +
            'fail there. Update or remove such formulas first (find_cells locates them), then retry.',
        }
      }
    }
  }
  return null
}

export async function structuralDeleteFormulaError(
  state: LazyWorkbookState,
  workbook: { getSheets(): DeleteSheet[] },
  operation: DeleteSpanOp,
): Promise<DeleteSpanError | null> {
  if ([...state.editJournal.structuralOps.values()].some((ops) => ops.length > 0)) return null
  const sheets = workbook.getSheets()
  const spec = deleteSpanSpec(state, sheets, operation)
  const fileSheetIds = new Set(state.file.sheets.map((sheet) => sheet.id))
  for (const sheet of sheets) {
    const sheetId = sheet.getSheetId()
    if (isSheetRemoved(state.editJournal, sheetId)) continue
    const edited = sheetId === operation.sheetId
    const journalCells = state.editJournal.cells.get(sheetId)
    const formulas: FormulaAt[] = []
    if (journalCells) {
      for (const entry of journalCells.values()) {
        if (entry.formula) formulas.push({ ...entry, text: entry.formula })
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
        if (!cell.formula) continue
        // Only a CONTENT overwrite supersedes the file's formula text — a
        // style-only journal entry leaves the formula in force.
        const entry = journalCells?.get(`${cell.row}:${cell.column}`)
        if (entry && (entry.hasValue || entry.formula)) continue
        formulas.push({ ...cell, text: cell.formula })
      }
    }
    // Formulas on other sheets only shift through explicit qualifiers —
    // the same split the save applies.
    const error = deletedSpanError(formulas, spec, edited, sheet.getSheetName())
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
    getSheets(): (DeleteSheet & {
      getMaxRows(): number
      getMaxColumns(): number
      getRange(
        row: number,
        column: number,
        rows: number,
        columns: number,
      ): { getFormulas(): string[][] }
    })[]
  },
  operation: DeleteSpanOp,
): DeleteSpanError | null {
  // Session structural ops only invalidate the STREAMED path's texts (the
  // harvested index is in file coordinates); the full-load model already
  // reflects them, so formulaMode keeps checking.
  const structuralShifted = [...state.editJournal.structuralOps.values()].some(
    (ops) => ops.length > 0,
  )
  if (!state.formulaMode && structuralShifted) return null
  const sheets = workbook.getSheets()
  const spec = deleteSpanSpec(state, sheets, operation)
  for (const sheet of sheets) {
    const sheetId = sheet.getSheetId()
    if (isSheetRemoved(state.editJournal, sheetId)) continue
    const edited = sheetId === operation.sheetId
    const formulas: FormulaAt[] = []
    if (state.formulaMode) {
      // the live model already reflects every session edit
      const grid = sheet.getRange(0, 0, sheet.getMaxRows(), sheet.getMaxColumns()).getFormulas()
      grid.forEach((cells, row) =>
        cells.forEach((text, column) => {
          if (text) formulas.push({ text, row, column })
        }),
      )
    } else {
      const journalCells = state.editJournal.cells.get(sheetId)
      if (journalCells) {
        for (const entry of journalCells.values()) {
          if (entry.formula) formulas.push({ ...entry, text: entry.formula })
        }
      }
      const harvested = state.formulaText.get(sheetId)
      if (harvested) {
        for (const [key, text] of harvested) {
          const entry = journalCells?.get(key)
          if (entry && (entry.hasValue || entry.formula)) continue
          const [row = -1, column = -1] = key.split(':').map(Number)
          formulas.push({ text, row, column })
        }
      }
    }
    const error = deletedSpanError(formulas, spec, edited, sheet.getSheetName())
    if (error) return error
  }
  return null
}
