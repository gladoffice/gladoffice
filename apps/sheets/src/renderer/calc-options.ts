// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Excel's Calculation Options. Univer has no runtime auto/manual switch —
 * `initialFormulaComputing` only applies at workbook construction — so Manual
 * is a veto: a beforeCommandExecuted hook cancels the engine's calculation
 * kick-off mutation. (Cancelling — rather than letting the mutation run with
 * an emptied payload — matters: even an empty calculation cycle refreshes
 * volatile functions and fires calculationEnd, which manual mode must not
 * do.) Recalc requests we issue ourselves either carry `forceCalculation`
 * (Calculate Now) or set `allowNext` (Calculate Sheet).
 */
import {
  CustomCommandExecutionError,
  ICommandService,
  type ICellData,
  LifecycleService,
  LifecycleStages,
} from '@univerjs/core'

import type { UniverRuntime, UniverWorksheet } from './univer-state'

const START_MUTATION = 'formula.mutation.set-formula-calculation-start'
const NOTIFICATION_MUTATION = 'formula.mutation.set-formula-calculation-notification'
/// FormulaExecutedStateType.STOP_EXECUTION (@univerjs/engine-formula)
const STOP_EXECUTION = 1
const SET_RANGE_VALUES = 'sheet.mutation.set-range-values'
const STRUCTURAL_COMMAND = /^sheet\.command\.(insert|remove|delete|move)-/

interface CalcState {
  manual: boolean
  allowNext: boolean
  /// The ribbon's Manual/Automatic echo follows changes from any caller.
  readonly listeners: Set<(manual: boolean) => void>
}

/// Keyed by runtime so a disposed Univer instance takes its veto hook and
/// mode with it instead of poisoning the next one.
const states = new WeakMap<UniverRuntime, CalcState>()

function stateFor(runtime: UniverRuntime): CalcState {
  const existing = states.get(runtime)
  if (existing) return existing
  const state: CalcState = { manual: false, allowNext: false, listeners: new Set() }
  states.set(runtime, state)
  const commandService = runtime.univer.__getInjector().get(ICommandService)
  commandService.beforeCommandExecuted((command) => {
    if (command.id === SET_RANGE_VALUES && state.manual) keepResultsOfMovedFormulas(command)
    if (command.id !== START_MUTATION || !state.manual || state.allowNext) return
    const params = command.params as { forceCalculation?: boolean } | undefined
    if (params?.forceCalculation) return
    // Univer cleans its command-execution stack only on the success path,
    // so a veto would strand the entry pushed for this dispatch — and every
    // later mutation findLast-scans that stack. The hook gets the very
    // object that was pushed; remove it by identity here, synchronously,
    // before the throw, so the stack never holds a stranded entry for even
    // a tick. Nested dispatches are unaffected: their cleanups also remove
    // by identity (toDisposable(() => remove(stack, item))). (Private field
    // by necessity; if an upgrade renames it the veto still works and only
    // this cleanup degrades.)
    const stack = (commandService as unknown as { _commandExecutionStack?: unknown[] })
      ._commandExecutionStack
    const index = stack?.indexOf(command) ?? -1
    if (index >= 0) stack?.splice(index, 1)
    throw new CustomCommandExecutionError('manual calculation mode')
  })
  return state

  /**
   * A structural edit (a row, column or cell insert, removal or move, a cut and paste, a
   * sheet's insert or removal) rewrites the references of the formulas it
   * shifts and clears their results (`v: null, t: null`) so that the engine recalculates
   * them; in Manual calculation nothing does, and the cells went blank. Excel keeps the
   * last result until the user recalculates, so here the clear is dropped and the moved
   * cell keeps its value. Typed formulas get the same clear but stay blank: only a
   * structural command (the outermost one on the stack) qualifies.
   */
  function keepResultsOfMovedFormulas(command: { params?: object }): void {
    const stack = (commandService as unknown as { _commandExecutionStack?: { id: string }[] })
      ._commandExecutionStack
    if (!STRUCTURAL_COMMAND.test(stack?.[0]?.id ?? '')) return
    const { cellValue } = command.params as { cellValue?: Record<string, Record<string, object>> }
    for (const columns of Object.values(cellValue ?? {}))
      for (const cell of Object.values(columns) as ICellData[])
        if ((cell.f || cell.si) && cell.v === null && cell.t === null) {
          delete cell.v
          delete cell.t
        }
  }
}

export function isManualCalculation(runtime: UniverRuntime | null): boolean {
  return runtime !== null && stateFor(runtime).manual
}

export function setManualCalculation(runtime: UniverRuntime, manual: boolean): void {
  const state = stateFor(runtime)
  if (state.manual === manual) return
  state.manual = manual
  for (const listener of state.listeners) listener(manual)
}

/** Calls `listener` whenever the mode changes; returns the unsubscribe. */
export function onCalculationModeChange(
  runtime: UniverRuntime,
  listener: (manual: boolean) => void,
): () => void {
  const { listeners } = stateFor(runtime)
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/// Opening another file in the same runtime starts back at automatic —
/// calculation mode is workbook state here, not editor state.
export function resetCalculationMode(runtime: UniverRuntime | null): void {
  if (runtime) setManualCalculation(runtime, false)
}

export function calculateNow(runtime: UniverRuntime): void {
  runtime.univerAPI.getFormula().executeCalculation()
}

/**
 * Calculate Now, resolved once its results are in the cells (conversions.md, Formula results
 * are settled). Univer's onCalculationResultApplied is not used: it ends as "nothing to
 * compute" when no calculation starts within 500 ms, and the start sits behind a 100 ms
 * debounce timer that runs late under load.
 */
export async function calculateNowApplied(runtime: UniverRuntime): Promise<void> {
  const injector = runtime.univer.__getInjector()
  const lifecycle = injector.get(LifecycleService)
  // Univer creates its calculation trigger only at Rendered: a request made earlier (a
  // headless page exports before the grid draws) is heard by nobody
  if (lifecycle.stage < LifecycleStages.Rendered) await lifecycle.onStage(LifecycleStages.Rendered)
  const commands = injector.get(ICommandService)
  await new Promise<void>((resolve) => {
    // the debounce merges the request into the next start, and a stop restarts with it
    let forced = false
    const listener = commands.onCommandExecuted((command) => {
      if (command.id === START_MUTATION) {
        forced =
          (command.params as { forceCalculation?: boolean } | undefined)?.forceCalculation === true
        return
      }
      if (command.id !== NOTIFICATION_MUTATION || !forced) return
      const state = (command.params as { functionsExecutedState?: number } | undefined)
        ?.functionsExecutedState
      // Univer reports a stop twice, the second time after the restart has begun
      if (state === undefined || state === STOP_EXECUTION) return
      // the engine applies the results to the cells before it sends this notification
      listener.dispose()
      resolve()
    })
    calculateNow(runtime)
  })
}

export function hasFormulas(runtime: UniverRuntime): boolean {
  const sheets = runtime.univerAPI.getActiveWorkbook()?.getSheets() ?? []
  return sheets.some((sheet) => {
    let found = false
    sheet
      .getSheet()
      .getCellMatrix()
      .forValue((_row, _column, cell) => {
        found = Boolean(cell?.f || cell?.si)
        return !found
      })
    return found
  })
}

/// F9's little sibling: recalc only the active sheet. dirtyNameMap marks
/// every formula on the sheet dirty (Shift+F9 semantics — formulas whose
/// precedents live on other sheets recalc too); dirtyRanges additionally
/// dirties dependents of this sheet's cells elsewhere in the workbook.
export function calculateSheet(runtime: UniverRuntime, target?: UniverWorksheet): void {
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const worksheet = target ?? workbook?.getActiveSheet()
  if (!workbook || !worksheet) return
  const sheet = worksheet.getSheet()
  const commandService = runtime.univer.__getInjector().get(ICommandService)
  const unitId = workbook.getId()
  const sheetId = worksheet.getSheetId()
  const state = stateFor(runtime)
  state.allowNext = true
  try {
    commandService.syncExecuteCommand(START_MUTATION, {
      commands: [],
      dirtyRanges: [
        {
          unitId,
          sheetId,
          range: {
            startRow: 0,
            endRow: sheet.getRowCount() - 1,
            startColumn: 0,
            endColumn: sheet.getColumnCount() - 1,
          },
        },
      ],
      dirtyNameMap: { [unitId]: { [sheetId]: worksheet.getSheetName() } },
    })
  } finally {
    state.allowNext = false
  }
}
