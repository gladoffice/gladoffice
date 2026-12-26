// SPDX-License-Identifier: Apache-2.0
/// Whether the value just entered in a cell stays (docs/spec/editors/spreadsheet.md, An open
/// cell edit). Univer enters it, asks the cell's validation, and takes a refused value back
/// only when a rule that reads a cell or a formula has its result.
import { ICommandService, ObjectMatrix, type ICellData } from '@univerjs/core'
import {
  getVisibleRanges,
  SetRangeValuesCommand,
  SheetInterceptorService,
  type ISetRangeValuesCommandParams,
} from '@univerjs/sheets'
import { isManualCalculation } from './calc-options'
import type { UniverRuntime } from './univer-state'

export interface ActiveCellEditor {
  isCellEditing(): boolean
  endEditingAsync(save?: boolean): Promise<boolean>
}

type Verdict = ReturnType<SheetInterceptorService['onValidateCell']>
interface Entries {
  readonly pending: Set<Verdict>
  last: Verdict
}
const entriesOf = new WeakMap<UniverRuntime, Entries>()

/// How long a rule may take to answer.
const VERDICT_MS = 30_000

/** Keeps the validation's answer to each entry, from the sheet's start. */
export function watchEntries(runtime: UniverRuntime): void {
  const entries: Entries = { pending: new Set(), last: null }
  entriesOf.set(runtime, entries)
  // only onValidateCell's caller gets the answer: an interceptor behind Univer's
  // asynchronous one is never called
  const service = runtime.univer.__getInjector().get(SheetInterceptorService)
  const validate = service.onValidateCell
  service.onValidateCell = (...cell) => {
    const verdict = validate.apply(service, cell)
    entries.last = verdict
    entries.pending.add(verdict)
    const given = () => entries.pending.delete(verdict)
    void Promise.resolve(verdict).then(given, given)
    return verdict
  }
  fillShownRows(runtime)
}

/** Ctrl+Enter leaves the rows a filter hides as they are, as Delete, Ctrl+D and a paste do. */
function fillShownRows(runtime: UniverRuntime): void {
  const injector = runtime.univer.__getInjector()
  injector.get(ICommandService).beforeCommandExecuted(({ id, params }) => {
    if (id !== SetRangeValuesCommand.id) return
    const entry = params as ISetRangeValuesCommandParams
    const { range, value, unitId, subUnitId } = entry
    // only the cell editor names its Undo step
    if (!entry.redoUndoId || !range || range.startRow === range.endRow) return
    const shown = injector.invoke((get) => getVisibleRanges([range], get, unitId, subUnitId))
    if (
      shown.length === 1 &&
      shown[0]!.startRow === range.startRow &&
      shown[0]!.endRow === range.endRow
    )
      return
    const cells = new ObjectMatrix<ICellData>()
    for (const { startRow, endRow, startColumn, endColumn } of shown)
      for (let row = startRow; row <= endRow; row += 1)
        for (let column = startColumn; column <= endColumn; column += 1)
          cells.setValue(row, column, value as ICellData)
    entry.value = cells.getMatrix()
  })
}

/** Whether a cell is being edited, or a value entered has no answer yet. */
export function hasOpenEntry(
  editor: ActiveCellEditor | null | undefined,
  runtime: UniverRuntime | null,
): boolean {
  if (editor?.isCellEditing()) return true
  return runtime !== null && (entriesOf.get(runtime)?.pending.size ?? 0) > 0
}

/** Enters the cell being edited; false when it cannot be, or a value just entered is refused. */
export async function commitActiveCellEditor(
  editor: ActiveCellEditor | null | undefined,
  runtime: UniverRuntime | null,
): Promise<boolean> {
  if (!runtime || !hasOpenEntry(editor, runtime)) return true
  const entries = entriesOf.get(runtime)
  const asked = [...(entries?.pending ?? [])]
  if (editor?.isCellEditing()) {
    if (entries) entries.last = null
    if (!(await editor.endEditingAsync(true))) return false
    // refused at once, it is no longer pending
    asked.push(entries?.last)
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<boolean[]>((resolve) => {
    timer = setTimeout(
      () => {
        entries?.pending.clear()
        resolve([])
      },
      // in Manual calculation a rule's formula may get no result at all
      isManualCalculation(runtime) ? 0 : VERDICT_MS,
    )
  })
  try {
    return !(await Promise.race([Promise.all(asked), late])).includes(false)
  } finally {
    clearTimeout(timer)
  }
}
