// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  ICommandService,
  IUndoRedoService,
  IUniverInstanceService,
  type IUndoRedoItem,
} from '@univerjs/core'
import { SheetsFilterService } from '@univerjs/sheets-filter'
import { aiBulkUndoGate, type LazyWorkbookState, type UniverRuntime } from './univer-state'
import { preserveStyleReplay } from './style-replay-undo'
import { attachVisualUndoToLastStep, pushVisualUndo, topUndoElement } from './univer-sync'
import { filterInGrid } from './univer-sync/grid-filters'

/** A value beside the grid's mutations, and how it is put back (undefined: it was not there). */
interface Kept {
  value: unknown
  put(value: unknown): void
  /** what tells that an edit changed the value, where the value itself does not */
  mark?: unknown
}

function* fields(name: string, at: object, keys = Object.keys(at)): Iterable<[string, Kept]> {
  const target = at as Record<string, unknown>
  for (const key of keys) {
    const put = (value: unknown) => {
      if (value === undefined) delete target[key]
      else target[key] = value
    }
    yield [`${name} ${key}`, { value: target[key], put }]
  }
}

function* entries(name: string, at: Map<string, unknown>): Iterable<[string, Kept]> {
  for (const [key, value] of at) {
    const put = (next: unknown) => (next === undefined ? at.delete(key) : at.set(key, next))
    yield [`${name} ${key}`, { value, put }]
  }
}

function* members(name: string, at: Set<string>): Iterable<[string, Kept]> {
  for (const key of at)
    yield [
      `${name} ${key}`,
      { value: true, put: (there) => (there ? at.add(key) : at.delete(key)) },
    ]
}

const list = (name: string, at: unknown[]): [string, Kept] => [
  name,
  { value: [...at], put: (value) => at.splice(0, at.length, ...(value as unknown[])) },
]

/**
 * What an edit changes without a mutation of the grid, so that no history item has it
 * (docs/spec/editors/spreadsheet.md, One undo step). Values are replaced, never written
 * into; what is written in place is listed by its fields. A generator, so that a step, which
 * holds the `put` of what it changed, does not hold the whole reading with it.
 */
function* keptState(runtime: UniverRuntime, state: LazyWorkbookState): Iterable<[string, Kept]> {
  const { editJournal: journal, file } = state
  // by field: a zoom is no step, and outlives the Undo of the print setting before it
  for (const [sheetId, setup] of journal.pageSetup)
    for (const [field, value] of Object.entries(setup)) {
      const put = (next: unknown) => {
        const { [field as never]: _, ...rest } = journal.pageSetup.get(sheetId) ?? {}
        journal.pageSetup.set(sheetId, next === undefined ? rest : { ...rest, [field]: next })
      }
      yield [`page ${sheetId} ${field}`, { value, put }]
    }
  yield* entries('protection', journal.sheetProtection)
  yield* fields('workbook', journal.workbookProtection)
  yield* members('allowed', journal.protectedRangesDirty)
  yield* entries('ranges', state.sheetProtectedRanges)
  yield* fields('theme', journal.theme)
  yield* fields('file', file, ['themeColors', 'themeFonts', 'styles'])
  yield list('tables', journal.tableAdds)
  yield list('pivots', journal.pivotAdds)
  yield* members('cache', journal.pivotCacheRefresh)
  yield* entries('refresh', journal.pivotRefreshUpdates)
  yield* entries('definition', state.pivotDefinitions)
  for (const { id, pivotRanges, pivotTables } of file.sheets) {
    for (const [at, range] of pivotRanges.entries())
      yield* fields(`area ${id} ${at}`, range, ['endRow', 'endColumn'])
    for (const [at, pivot] of pivotTables.entries())
      yield* fields(`output ${id} ${at}`, pivot, ['outputRef'])
  }
  yield* members('filter', journal.filterDirty)
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const injector = runtime.univer.__getInjector()
  if (!workbook || !injector.has(SheetsFilterService)) return
  const filters = injector.get(SheetsFilterService)
  const unitId = workbook.getId()
  for (const sheet of workbook.getSheets()) {
    const sheetId = sheet.getSheetId()
    const filter = filters.getFilterModel(unitId, sheetId)
    // The rows are in the step when the edit made the grid calculate them, as its Undo does so
    // anew, from cells that may have changed since. Where they only moved with inserted or
    // deleted rows, the grid's Undo moves them back, and those that loaded since with them.
    const calculated = filter?.getAllFilterColumns().map(([, column]) => column.filteredOutRows)
    const table = filterInGrid(state, sheetId)
    const put = (rows: unknown) => {
      const now = filters.getFilterModel(unitId, sheetId)
      if (now && rows && table === filterInGrid(state, sheetId))
        now.filteredOutRows = rows as Set<number>
    }
    yield [
      `hidden ${sheetId} ${table}`,
      { value: filter?.filteredOutRows, put, mark: calculated && [filter, ...calculated] },
    ]
  }
}

const same = (a: unknown, b: unknown): boolean =>
  a === b ||
  (Array.isArray(a) &&
    Array.isArray(b) &&
    a.length === b.length &&
    a.every((item, at) => item === b[at]))

/** What one step changed, with the values from before it, and all as its last edit left it. */
interface Changes {
  readonly before: Map<string, Kept>
  readonly redraws: Set<() => void>
  after?: Map<string, Kept>
}
const noChanges = (): Changes => ({ before: new Map(), redraws: new Set() })
/** the changes of the batch that is open */
let open: Changes | null = null

const putAll = (values: [Kept, unknown][], redraws: Set<() => void>) => () => {
  for (const [at, value] of values) at.put(value)
  for (const redraw of redraws) redraw()
}

/** The changes as a step that takes them back and brings them again; null: there are none. */
function stepOf({ before, redraws, after }: Changes) {
  if (!before.size) return null
  return {
    undo: putAll(
      [...before.values()].map((at) => [at, at.value]),
      redraws,
    ),
    redo: putAll(
      [...before].map(([key, at]) => [at, after?.get(key)?.value]),
      redraws,
    ),
  }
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
  const before = new Map(keptState(runtime, state))
  return () => {
    const after = new Map(keptState(runtime, state))
    const changes = open ?? noChanges()
    changes.after = after
    for (const key of new Set([...before.keys(), ...after.keys()])) {
      const [was, is] = [before.get(key), after.get(key)]
      if (same(was?.mark ?? was?.value, is?.mark ?? is?.value)) continue
      if (redraw) changes.redraws.add(redraw)
      // the first value stands: it is the one from before the whole batch
      if (!changes.before.has(key))
        changes.before.set(key, { value: was?.value, put: (was ?? is)!.put })
    }
    const step = open ? null : stepOf(changes)
    if (step) attachVisualUndoToLastStep(runtime, step, previous)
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
  /** items that are not this batch's, though they come to the top of the history */
  const others = new Set<unknown>([service?.pitchTopUndoElement()])
  const openBatch = () => (batchUnitId ? service?.__tempBatchingUndoRedo(batchUnitId) : null)
  let undoBatching: { dispose(): void } | null | undefined
  try {
    undoBatching = openBatch()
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
  let changes = (open = noChanges())
  // Univer appends each command's undo group while batching. Undo must run
  // newer commands first (inserting rows or overwriting a cell depends on
  // this), preserving the mutation order inside each command's own group.
  const subscription = service
    ? service.undoRedoStatus$.subscribe(() => {
        const top = service.pitchTopUndoElement()
        const undone = service.pitchTopRedoElement()
        if (undone?.unitID === batchUnitId) {
          // A person pressed Undo while the run waits. What the run does next is a step of its
          // own: Univer would add it to the item that is on top now.
          others.add(top).add(undone)
          if (!entry) return
          // its cells are back already: the settings follow, and stay with them for a Redo
          const step = stepOf(changes)
          if (step) {
            pushVisualUndo(runtime, step, entry)
            const { id, params } = entry.undoMutations.at(-1)!
            runtime.univer.__getInjector().get(ICommandService).syncExecuteCommand(id, params)
          }
          changes = open = noChanges()
          entry = null
          undoBatching?.dispose()
          undoBatching = openBatch()
          return
        }
        if (!top || others.has(top) || top.unitID !== batchUnitId) return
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
        open = null
        // a run too large for the history has no step at all
        const step = options.userAction || !aiBulkUndoGate.dropped ? stepOf(changes) : null
        if (step) pushVisualUndo(runtime, step, entry)
        subscription?.unsubscribe()
        // Style-only history replays without clearing the formulas underneath.
        if (entry) {
          preserveStyleReplay(runtime, entry.undoMutations)
          preserveStyleReplay(runtime, entry.redoMutations)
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
