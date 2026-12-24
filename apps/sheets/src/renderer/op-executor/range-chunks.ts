// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** Helpers shared by the range-level ops: chunk guards, rich-text reads, formula-result waits (op-executor.ts). */
import type { LazyWorkbookState, UniverWorksheet } from '../univer-state'
import type { OpRun } from './types'

export function richCellText(cell: unknown): string | null {
  const stream = (cell as { p?: { body?: { dataStream?: unknown } } } | null | undefined)?.p?.body
    ?.dataStream
  return typeof stream === 'string' ? stream.replace(/\r\n$/, '').replace(/\r/g, '\n') : null
}

/// Formula cells checked for results before values are read; above this the
/// range is read as it is (a wait would rescan it every poll).
const FORMULA_RESULT_WAIT_MAX_CELLS = 20_000
const FORMULA_RESULT_WAIT_MS = 5_000

/**
 * A workbook just opened holds its formulas without results until the
 * engine's first calculation lands (fully loaded mode recalculates instead of
 * installing the file's cached values); reading results then would freeze
 * blanks. Waits, bounded, until every formula cell of `bounds` has a result.
 */
export async function awaitFormulaResults(
  state: LazyWorkbookState,
  sheet: UniverWorksheet,
  bounds: { startRow: number; endRow: number; startColumn: number; endColumn: number },
): Promise<void> {
  if (!state.formulaMode) return
  const rows = bounds.endRow - bounds.startRow + 1
  const columns = bounds.endColumn - bounds.startColumn + 1
  if (rows * columns > FORMULA_RESULT_WAIT_MAX_CELLS) return
  const deadline = Date.now() + FORMULA_RESULT_WAIT_MS
  for (;;) {
    const pending = sheet
      .getRange(bounds.startRow, bounds.startColumn, rows, columns)
      .getCellDatas()
      .some((row) => row.some((cell) => (cell?.f || cell?.si) && (cell.v ?? null) === null))
    if (!pending || Date.now() >= deadline) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

/** The computed value Paste Special › Values writes for a formula cell. A
 * formula the engine cannot compute still shows the file's cached result
 * through a display-only interceptor while the model holds an error, so that
 * case pastes the visible text (as convert_to_values does). */
export function pastedFormulaValue(cell: {
  v: string | number | boolean | null
  t: number | null
  display: string | number | boolean | null
}): { v: string | number | boolean | null; t?: number } {
  const engineError = typeof cell.v === 'string' && cell.v.startsWith('#')
  if ((cell.v === null || engineError) && cell.display !== null && cell.display !== cell.v)
    return { v: cell.display }
  return { v: cell.v, ...(cell.t != null ? { t: cell.t } : {}) }
}

/** A chunk runs synchronously after streaming; authority must be checked there. */
export function guardedChunk<T>(
  run: OpRun,
  apply: (chunk: T) => void,
  mutates = true,
): (chunk: T) => void {
  return (chunk) => {
    if (mutates) return run.write(() => apply(chunk))
    run.assertCurrent()
    apply(chunk)
  }
}
