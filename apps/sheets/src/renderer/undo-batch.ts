// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { IUndoRedoService, IUniverInstanceService, type IUndoRedoItem } from '@univerjs/core'
import { aiBulkUndoGate, type UniverRuntime } from './univer-state'
import { preserveStyleReplay } from './style-replay-undo'

/**
 * Takes back the last step of a workbook inside `own` (agent-rpc.md, Places): Univer's Undo has
 * changed the grid by the time it returns its promise.
 */
export async function undoLastStep(
  runtime: UniverRuntime,
  unitId: string,
  own: (write: () => void) => unknown,
): Promise<void> {
  runtime.univer.__getInjector().get(IUniverInstanceService).focusUnit(unitId)
  let undone: Promise<boolean> | undefined
  own(() => void (undone = runtime.univerAPI.undo()))
  await undone
}

/**
 * All commands of one batch merge into a single undo item (⌘Z / [Undo] rolls
 * back the whole batch in one step). Settle before reading
 * `aiBulkUndoGate.dropped` or offering Undo/Redo to the caller.
 *
 * Undo runs newer commands first and keeps formulas under style-only history
 * intact on Undo/Redo (`style-replay-undo.ts`). `userAction` is for ribbon and
 * dialog actions that issue several native commands (Subtotal, Cell Styles, Merge,
 * font size and colour, borders): it leaves the AI undo cell budget out, so the
 * user's own action stays undoable as its separate commands were.
 */
export function beginUndoBatch(
  runtime: UniverRuntime,
  options: { userAction?: boolean } = {},
): { settle(): void; step(): IUndoRedoItem | null } {
  const batchUnitId = runtime.univerAPI.getActiveWorkbook()?.getId()
  const service = batchUnitId ? runtime.univer.__getInjector().get(IUndoRedoService) : null
  const previous = service?.pitchTopUndoElement()
  let undoBatching: { dispose(): void } | null | undefined
  try {
    undoBatching = batchUnitId ? service?.__tempBatchingUndoRedo(batchUnitId) : null
  } catch (error: unknown) {
    // Univer allows one batch per unit, and every command pushed for the unit
    // while it is open joins it. A user action that starts while an AI apply
    // holds the batch therefore cannot open its own: its commands join the AI
    // run's undo item, and one Undo reverts both. The AI paths keep failing
    // loudly.
    if (!options.userAction) throw error
    return { settle() {}, step: () => null }
  }
  let entry: IUndoRedoItem | null = null
  let undoCount = 0
  // Univer appends each command's undo group while batching. Undo must run
  // newer commands first (inserting rows or overwriting a cell depends on
  // this), preserving the mutation order inside each command's own group.
  const subscription = service
    ? service.undoRedoStatus$.subscribe(() => {
        const top = service.pitchTopUndoElement()
        if (!top || top === previous || top.unitID !== batchUnitId) return
        if (top !== entry) {
          entry = top
          undoCount = top.undoMutations.length
          return
        }
        const appended = top.undoMutations.splice(undoCount)
        top.undoMutations.unshift(...appended)
        undoCount = top.undoMutations.length
      })
    : undefined
  if (!options.userAction) {
    aiBulkUndoGate.active = true
    aiBulkUndoGate.dropped = false
    aiBulkUndoGate.cells = 0
    aiBulkUndoGate.pushed = 0
  }
  let settled = false
  return {
    /** The batch's own undo item while it is the newest in the history. */
    step() {
      return service?.pitchTopUndoElement() === entry ? entry : null
    },
    settle() {
      if (settled) return
      settled = true
      try {
        subscription?.unsubscribe()
        // Style-only history replays without clearing the formulas underneath.
        const top = service?.pitchTopUndoElement()
        if (top && top === entry) {
          preserveStyleReplay(runtime, top.undoMutations)
          preserveStyleReplay(runtime, top.redoMutations)
        }
      } finally {
        try {
          undoBatching?.dispose()
        } finally {
          if (!options.userAction) aiBulkUndoGate.active = false
        }
      }
    },
  }
}
