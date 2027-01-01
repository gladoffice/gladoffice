// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { IUndoRedoService, IUniverInstanceService, type IUndoRedoItem } from '@univerjs/core'
import { areaText } from '@gladoffice/xlsx-gateway/glad/move-references'
import { aiBulkUndoGate, type LazyWorkbookState, type UniverRuntime } from './univer-state'
import { preserveStyleReplay } from './style-replay-undo'
import { attachVisualUndoToLastStep, pushVisualUndo, topUndoElement } from './univer-sync'
import { filtersOn, type HeldFilter, putFilter } from './univer-sync/grid-filters'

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
  yield* members('pivot gone', journal.pivotRemovals)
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
  yield* members('filter of', journal.filtersEdited)
  const { preloadComplete } = state.flags
  for (const sheet of runtime.univerAPI.getActiveWorkbook()?.getSheets() ?? []) {
    const sheetId = sheet.getSheetId()
    for (const value of filtersOn(runtime, state, sheetId)) {
      const { table = '', range, columns, rows } = value
      // The grid's Undo would calculate the rows anew, from cells that may have changed since, and in
      // the filter it shows. While rows still load it is left to move those that loaded since, with
      // the criteria (filter-moves.ts).
      const mark = JSON.stringify(
        preloadComplete
          ? [columns, areaText(range), ...rows]
          : [columns?.map((one) => ({ ...one, colId: 0 }))],
      )
      const put = (was: unknown) =>
        putFilter(runtime, state, sheetId, table, was as HeldFilter | undefined)
      yield [`filter ${sheetId} ${table}`, { value, put, mark }]
    }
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
/** the changes of the batch whose window is open */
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

interface History {
  _batchingStatus: Map<string, number>
  _getUndoStack(unitId: string): IUndoRedoItem[] | null
  _updateStatus(): void
}

interface UndoBatch {
  settle(): void
  /** The batch's own undo item while it is the newest in the history. */
  step(): IUndoRedoItem | null
  /**
   * Runs a write of a batch that waits: only what is written inside joins the batch. After a step
   * of somebody else the rest is an item of its own; `under` puts it into the first item all the
   * same, for what takes a write of the batch back.
   */
  own<T>(write: () => T, under?: boolean): T
}

/**
 * All commands of one batch merge into a single undo item (⌘Z / [Undo] rolls
 * back the whole batch in one step). Settle before reading
 * `aiBulkUndoGate.dropped` or offering Undo/Redo to the caller.
 *
 * Undo runs newer commands first and keeps formulas under style-only history
 * intact on Undo/Redo (`style-replay-undo.ts`). `userAction` is for ribbon and
 * dialog actions that issue several native commands (Subtotal, Cell Styles, Merge,
 * font size and colour, borders) without a wait: all until `settle` is the batch's,
 * and the AI undo cell budget is left out, so the user's own action stays undoable as
 * its separate commands were. Any other batch may wait, and takes only what `own` runs:
 * what a person does meanwhile has steps of its own.
 */
export function beginUndoBatch(
  runtime: UniverRuntime,
  options: { userAction?: boolean } = {},
): UndoBatch {
  const unitId = runtime.univerAPI.getActiveWorkbook()?.getId() ?? ''
  const service = unitId ? runtime.univer.__getInjector().get(IUndoRedoService) : null
  const history = service as unknown as History | null
  const stack = () => history?._getUndoStack(unitId) ?? []
  /** the grid's part of a window: while it is open Univer adds every command to one item */
  let window: { dispose(): void } | null | undefined
  let entry: IUndoRedoItem | null = null
  let undoCount = 0
  /** a step of somebody else came after the item, or an Undo took it back */
  let interrupted = false
  let changes = noChanges()
  let settings: { undo(): void; redo(): void } | undefined

  /** The settings are the last mutation both ways: they stand over what the others calculate. */
  const keepSettings = () => {
    // a run too large for the history has no step at all
    if (!changes.before.size || (!options.userAction && aiBulkUndoGate.dropped)) return
    if (settings && entry) {
      const redos = entry.redoMutations
      const at = redos.findIndex(
        ({ params }) => (params as { step?: unknown } | undefined)?.step === settings,
      )
      redos.push(...redos.splice(at, 1))
      return
    }
    const own = changes
    settings = { undo: () => stepOf(own)?.undo(), redo: () => stepOf(own)?.redo() }
    pushVisualUndo(runtime, settings, entry)
    undoCount = entry?.undoMutations.length ?? 0
  }
  const finish = () => {
    // Style-only history replays without clearing the formulas underneath.
    if (entry) {
      preserveStyleReplay(runtime, entry.undoMutations)
      preserveStyleReplay(runtime, entry.redoMutations)
    }
    entry = null
    settings = undefined
    interrupted = false
    changes = noChanges()
  }
  // Univer appends each command's undo group while batching. Undo must run
  // newer commands first (inserting rows or overwriting a cell depends on
  // this), preserving the mutation order inside each command's own group.
  /** the steps there were when the window opened: a new part too large for the history shows them */
  let others = new Set<IUndoRedoItem>()
  const subscription = service?.undoRedoStatus$.subscribe(() => {
    const top = stack().at(-1)
    if (!window && entry && top !== entry) interrupted = true
    if (!window || !top || others.has(top)) return
    if (top !== entry) {
      entry = top
      undoCount = top.undoMutations.length
      return
    }
    const appended = top.undoMutations.splice(undoCount)
    top.undoMutations.unshift(...appended)
    undoCount = top.undoMutations.length
  })
  const enter = () => {
    window = service?.__tempBatchingUndoRedo(unitId)
    open = changes
    others = new Set(stack())
    if (entry && entry === stack().at(-1)) {
      others.delete(entry)
      history!._batchingStatus.set(unitId, 1)
    }
    if (!options.userAction) aiBulkUndoGate.active = true
  }
  const leave = () => {
    try {
      open = null
      keepSettings()
    } finally {
      window?.dispose()
      window = null
      if (!options.userAction) aiBulkUndoGate.active = false
    }
  }

  if (options.userAction) {
    try {
      enter()
    } catch {
      // Univer allows one batch per unit. A user action that an AI operation or another
      // action runs belongs to that one's item.
      subscription?.unsubscribe()
      return { settle() {}, step: () => null, own: (write) => write() }
    }
  } else {
    aiBulkUndoGate.dropped = false
    aiBulkUndoGate.cells = 0
    aiBulkUndoGate.pushed = 0
    aiBulkUndoGate.item = undefined
  }
  let settled = false
  return {
    step: () => (entry && stack().at(-1) === entry ? entry : null),
    own(write, under = false) {
      if (window || settled) return write()
      const first = under && entry && stack().includes(entry) ? entry : null
      const parts = { settings, changes }
      if (interrupted) {
        if (!first) finish()
        else [entry, settings, changes] = [null, undefined, noChanges()]
      }
      enter()
      try {
        return write()
      } finally {
        leave()
        if (first && entry !== first) {
          const late = entry as IUndoRedoItem | null
          if (late) {
            stack().splice(stack().indexOf(late), 1)
            first.undoMutations.unshift(...late.undoMutations)
            first.redoMutations.push(...late.redoMutations)
            history!._updateStatus()
          }
          entry = first
          ;({ settings, changes } = parts)
          undoCount = first.undoMutations.length
          keepSettings()
        }
      }
    },
    settle() {
      if (settled) return
      settled = true
      try {
        if (window) leave()
      } finally {
        subscription?.unsubscribe()
        const done = entry
        finish()
        entry = done
      }
    },
  }
}
