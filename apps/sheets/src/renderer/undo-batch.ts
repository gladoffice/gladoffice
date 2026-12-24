// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { IUndoRedoService } from '@univerjs/core'
import { SheetsFilterService } from '@univerjs/sheets-filter'
import { aiBulkUndoGate, type LazyWorkbookState, type UniverRuntime } from './univer-state'
import { preserveStyleReplay } from './style-replay-undo'
import { attachVisualUndoToLastStep, topUndoElement } from './univer-sync'

/** A value beside the grid's mutations, and how it is put back (undefined: it was not there). */
interface Kept {
  value: unknown
  put(value: unknown): void
}

/**
 * What an edit changes without a mutation of the grid, so that no history item has it
 * (docs/spec/editors/spreadsheet.md, One undo step). Values are replaced, never written
 * into; what is written in place is listed by its fields.
 */
function keptState(runtime: UniverRuntime, state: LazyWorkbookState): Map<string, Kept> {
  const kept = new Map<string, Kept>()
  const { editJournal: journal, file } = state
  const keep = (key: string, value: unknown, put: Kept['put']) => kept.set(key, { value, put })
  const fields = (name: string, at: object, keys = Object.keys(at)) => {
    const target = at as Record<string, unknown>
    for (const key of keys)
      keep(`${name} ${key}`, target[key], (value) => {
        if (value === undefined) delete target[key]
        else target[key] = value
      })
  }
  const entries = (name: string, at: Map<string, unknown>) => {
    for (const [key, value] of at)
      keep(`${name} ${key}`, value, (next) => {
        if (next === undefined) at.delete(key)
        else at.set(key, next)
      })
  }
  const members = (name: string, at: Set<string>) => {
    for (const key of at)
      keep(`${name} ${key}`, true, (there) => {
        if (there) at.add(key)
        else at.delete(key)
      })
  }
  const list = (name: string, at: unknown[]) =>
    keep(name, [...at], (value) => at.splice(0, at.length, ...(value as unknown[])))
  // by field: a zoom is no step, and outlives the Undo of the print setting before it
  for (const [sheetId, setup] of journal.pageSetup)
    for (const [field, value] of Object.entries(setup))
      keep(`page ${sheetId} ${field}`, value, (next) => {
        const { [field as never]: _, ...rest } = journal.pageSetup.get(sheetId) ?? {}
        journal.pageSetup.set(sheetId, next === undefined ? rest : { ...rest, [field]: next })
      })
  entries('protection', journal.sheetProtection)
  fields('workbook', journal.workbookProtection)
  members('allowed', journal.protectedRangesDirty)
  entries('ranges', state.sheetProtectedRanges)
  fields('theme', journal.theme)
  fields('file', file, ['themeColors', 'themeFonts', 'styles'])
  list('tables', journal.tableAdds)
  list('pivots', journal.pivotAdds)
  members('cache', journal.pivotCacheRefresh)
  entries('refresh', journal.pivotRefreshUpdates)
  entries('definition', state.pivotDefinitions)
  for (const { id, pivotRanges, pivotTables } of file.sheets) {
    pivotRanges.forEach((range, at) => fields(`area ${id} ${at}`, range, ['endRow', 'endColumn']))
    pivotTables.forEach((pivot, at) => fields(`output ${id} ${at}`, pivot, ['outputRef']))
  }
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const injector = runtime.univer.__getInjector()
  if (!workbook || !injector.has(SheetsFilterService)) return kept
  const filters = injector.get(SheetsFilterService)
  const unitId = workbook.getId()
  // Undo of a filter command calculates the rows anew, from cells that may have changed since
  for (const sheet of workbook.getSheets()) {
    const sheetId = sheet.getSheetId()
    keep(`hidden ${sheetId}`, filters.getFilterModel(unitId, sheetId)?.filteredOutRows, (rows) => {
      const filter = filters.getFilterModel(unitId, sheetId)
      if (filter && rows) filter.filteredOutRows = rows as Set<number>
    })
  }
  return kept
}

const same = (a: unknown, b: unknown): boolean =>
  a === b ||
  (Array.isArray(a) &&
    Array.isArray(b) &&
    a.length === b.length &&
    a.every((item, at) => item === b[at]))

/** What one step changed of the kept state, with the values from before it. */
interface Changes {
  readonly before: Map<string, Kept>
  readonly redraws: Set<() => void>
  state?: LazyWorkbookState
}
const noChanges = (): Changes => ({ before: new Map(), redraws: new Set() })
/** the changes of the batch that is open */
let open: Changes | null = null

/** Appends the changes to the step made since `previous` was the newest, or makes one. */
function attachChanges(runtime: UniverRuntime, changes: Changes, previous: unknown): void {
  const { before, redraws, state } = changes
  if (!state) return
  const now = keptState(runtime, state)
  const put = (values: [Kept, unknown][]) => () => {
    for (const [at, value] of values) at.put(value)
    for (const redraw of redraws) redraw()
  }
  const undo = put([...before.values()].map((at) => [at, at.value]))
  const redo = put([...before].map(([key, at]) => [at, now.get(key)?.value]))
  attachVisualUndoToLastStep(runtime, { undo, redo }, previous)
}

/**
 * Reads the kept state now and again when the returned function is called; the difference
 * goes to the open batch, else to the step made in between. Both readings must come in one
 * run of the event loop: what loads, or what a person does, while an edit waits is not the
 * edit's. `redraw` runs after an Undo or Redo that changes something of it.
 */
export function watchKeptState(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  redraw?: () => void,
): () => void {
  const previous = topUndoElement(runtime)
  const before = keptState(runtime, state)
  return () => {
    const after = keptState(runtime, state)
    const changes = open ?? noChanges()
    for (const key of new Set([...before.keys(), ...after.keys()])) {
      const [was, is] = [before.get(key), after.get(key)]
      if (same(was?.value, is?.value)) continue
      changes.state = state
      if (redraw) changes.redraws.add(redraw)
      // the first value stands: it is the one from before the whole batch
      if (!changes.before.has(key))
        changes.before.set(key, { value: was?.value, put: (was ?? is)!.put })
    }
    if (!open) attachChanges(runtime, changes, previous)
  }
}

/**
 * Runs an edit as one undo step, with what it changes beside the grid's mutations. Inside
 * an open batch it joins that step. Of an edit that waits, only what it writes before the
 * wait is read: call this again around what it writes after.
 */
export function inOneStep<T>(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  edit: () => T,
  redraw?: () => void,
): T {
  const batch = open ? null : beginUndoBatch(runtime, { userAction: true })
  const done = watchKeptState(runtime, state, redraw)
  try {
    return edit()
  } finally {
    done()
    batch?.settle()
  }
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
): { settle(): void; pushed(): boolean } {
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
    return { settle() {}, pushed: () => false }
  }
  let entry: ReturnType<IUndoRedoService['pitchTopUndoElement']> = null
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
  const changes = (open = noChanges())
  let settled = false
  return {
    /** Whether the batch's own undo item is the newest in the history. */
    pushed() {
      return !!entry && service?.pitchTopUndoElement() === entry
    },
    settle() {
      if (settled) return
      settled = true
      try {
        open = null
        // a run too large for the history has no step at all
        if (options.userAction || !aiBulkUndoGate.dropped) attachChanges(runtime, changes, previous)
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
