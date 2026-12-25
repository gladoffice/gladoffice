// SPDX-License-Identifier: Apache-2.0
/**
 * Formula-safe Undo/Redo for style-only cell mutations.
 *
 * Univer's command service stamps every mutation it runs with the id of the
 * enclosing command (`params.trigger`). Undo and Redo run the stored
 * mutations inside the Undo/Redo command, so a style-only
 * `sheet.mutation.set-range-values` loses its original style trigger. The
 * formula controllers then read the style-only payload as cells without
 * formulas and clear the formulas underneath it.
 *
 * `preserveStyleReplay` rewrites such entries in a history item to a mutation
 * that runs the same cell mutation with `onlyLocal`, which the formula
 * controllers skip. The cell mutation itself still runs, so the App journal
 * listener records the style change as before.
 *
 * Paste Special › Formats writes through the same mutation on every path: the
 * agent's copyRange (`replaceRangeStyles`) and Univer's clipboard
 * (`installFormulaSafeFormatPaste`), so the target's formulas stay. Its undo
 * writes styles only, from one snapshot per cell, and puts the text runs'
 * formatting back beside the cell mutation, so the journal records no value.
 */
import {
  CommandType,
  ICommandService,
  IUndoRedoService,
  IUniverInstanceService,
  ObjectMatrix,
  Tools,
  type ICellData,
  type IDisposable,
  type IMutationInfo,
  type IStyleData,
  type ITextRun,
  type Nullable,
  type Workbook,
} from '@univerjs/core'
import { IActiveDirtyManagerService } from '@univerjs/engine-formula'
import type { FRange } from '@univerjs/sheets/facade'
import { ISheetClipboardService, PREDEFINED_HOOK_NAME_PASTE } from '@univerjs/sheets-ui'
import { actsFor } from './edit-journal'
import type { UniverRuntime } from './univer-state'

const STYLE_REPLAY_MUTATION = 'gladoffice.mutation.replay-style'
const SET_RANGE_VALUES_MUTATION = 'sheet.mutation.set-range-values'
const registered = new WeakSet<UniverRuntime['univer']>()
const wrapped = new WeakSet<object>()

type Cells = Record<number, Record<number, Nullable<ICellData>>>
type Runs = Record<number, Record<number, ITextRun[]>>
interface ReplayParams {
  unitId: string
  subUnitId: string
  cellValue: Cells
  /** Text runs to put back after the style write, which rewrites them. */
  runs?: Runs
}

/** Registers the replay mutation once per Univer instance. Idempotent; call it
 * before history that may contain the mutation is replayed on a runtime. */
function ensureStyleReplayMutation(runtime: UniverRuntime): void {
  if (registered.has(runtime.univer)) return
  registered.add(runtime.univer)
  runtime.univer
    .__getInjector()
    .get(ICommandService)
    .registerCommand({
      id: STYLE_REPLAY_MUTATION,
      type: CommandType.MUTATION,
      handler: (accessor, payload) => {
        const { runs, ...params } = payload as ReplayParams
        actsFor(params, payload as object)
        const done = accessor
          .get(ICommandService)
          .syncExecuteCommand(SET_RANGE_VALUES_MUTATION, params, { onlyLocal: true })
        if (!done || !runs) return done
        const cells = accessor
          .get(IUniverInstanceService)
          .getUnit<Workbook>(params.unitId)
          ?.getSheetBySheetId(params.subUnitId)
          ?.getCellMatrix()
        for (const [row, columns] of Object.entries(runs))
          for (const [column, textRuns] of Object.entries(columns)) {
            const body = cells?.getValue(+row, +column)?.p?.body
            // a copy each time: Redo rewrites the live cell's runs in place
            if (body) body.textRuns = Tools.deepClone(textRuns)
          }
        return true
      },
    })
  // onlyLocal also skips the dependents' recalculation, and a number format is an input
  // (`=ISDATE(A1)`): the replay marks its cells dirty itself, as Univer's numfmt write does
  const injector = runtime.univer.__getInjector()
  if (injector.has(IActiveDirtyManagerService))
    injector.get(IActiveDirtyManagerService).register(STYLE_REPLAY_MUTATION, {
      commandId: STYLE_REPLAY_MUTATION,
      getDirtyData: ({ params }) => {
        const { unitId, subUnitId: sheetId, cellValue } = params as ReplayParams
        // an empty write (a paste of the default style) has no range: Univer's would be A1
        if (Object.keys(cellValue).length === 0) return {}
        const range = new ObjectMatrix(cellValue).getRealRange()
        return { dirtyRanges: [{ unitId, sheetId, range }] }
      },
    })
}

function styleOnly(mutation: IMutationInfo): boolean {
  if (mutation.id !== SET_RANGE_VALUES_MUTATION) return false
  const params = mutation.params as { cellValue?: Record<string, Record<string, unknown>> }
  const cells = Object.values(params.cellValue ?? {}).flatMap((row) => Object.values(row))
  return (
    cells.length > 0 &&
    cells.every(
      (cell) => !!cell && typeof cell === 'object' && Object.keys(cell).length === 1 && 's' in cell,
    )
  )
}

/** Rewrites the style-only cell mutations of one history item in place. */
export function preserveStyleReplay(runtime: UniverRuntime, mutations: IMutationInfo[]): void {
  for (let index = 0; index < mutations.length; index++) {
    const mutation = mutations[index]!
    if (!styleOnly(mutation)) continue
    ensureStyleReplayMutation(runtime)
    mutations[index] = { id: STYLE_REPLAY_MUTATION, params: mutation.params }
  }
}

/** The same for each new step: Clear Formats and the grid's own style commands are in no batch. */
export function installStyleReplay(runtime: UniverRuntime): void {
  const history = runtime.univer.__getInjector().get(IUndoRedoService)
  history.undoRedoStatus$.subscribe(() => {
    const step = history.pitchTopUndoElement()
    if (!step || wrapped.has(step)) return
    wrapped.add(step)
    preserveStyleReplay(runtime, step.undoMutations)
    preserveStyleReplay(runtime, step.redoMutations)
  })
}

const replay = (params: ReplayParams): IMutationInfo => ({ id: STYLE_REPLAY_MUTATION, params })

/**
 * The undo of a formats paste over `cells`: a reset, then each cell's style as it is now
 * and its text runs. Never a value or `p`: in a streamed workbook a formula cell holds
 * only its cached result, some as rich text, and writing that back would save it as a
 * constant over the formula.
 */
function styleUndo(
  runtime: UniverRuntime,
  unitId: string,
  subUnitId: string,
  cells: Cells,
): IMutationInfo[] {
  const workbook = runtime.univer
    .__getInjector()
    .get(IUniverInstanceService)
    .getUnit<Workbook>(unitId)
  const sheet = workbook?.getSheetBySheetId(subUnitId)
  const reset: Cells = {}
  const back: Cells = {}
  const runs: Runs = {}
  for (const [row, columns] of Object.entries(cells))
    for (const column of Object.keys(columns)) {
      const cell = sheet?.getCellRaw(+row, +column)
      ;(reset[+row] ??= {})[+column] = { s: null }
      ;(back[+row] ??= {})[+column] = { s: workbook?.getStyles().getStyleByCell(cell) ?? null }
      const body = cell?.p?.body
      if (body) (runs[+row] ??= {})[+column] = Tools.deepClone(body.textRuns ?? [])
    }
  return [
    replay({ unitId, subUnitId, cellValue: reset }),
    replay({ unitId, subUnitId, cellValue: back, runs }),
  ]
}

/**
 * Replaces the cell styles of `range` with `styles` (null: the default) as one undo item:
 * a reset, then the new styles, both through the replay mutation.
 */
export function replaceRangeStyles(
  runtime: UniverRuntime,
  range: FRange,
  styles: (IStyleData | null)[][],
): void {
  const injector = runtime.univer.__getInjector()
  const unitId = range.getUnitId()
  const subUnitId = range.getSheetId()
  const { startRow, startColumn } = range.getRange()
  const reset: Cells = {}
  const after: Cells = {}
  styles.forEach((cells, r) =>
    cells.forEach((style, c) => {
      ;(reset[startRow + r] ??= {})[startColumn + c] = { s: null }
      if (style) (after[startRow + r] ??= {})[startColumn + c] = { s: style }
    }),
  )
  const undoMutations = styleUndo(runtime, unitId, subUnitId, reset)
  const redoMutations = [reset, after].map((cellValue) => replay({ unitId, subUnitId, cellValue }))
  ensureStyleReplayMutation(runtime)
  const commands = injector.get(ICommandService)
  for (const mutation of redoMutations) commands.syncExecuteCommand(mutation.id, mutation.params)
  injector.get(IUndoRedoService).pushUndoRedo({ unitID: unitId, undoMutations, redoMutations })
  // Univer closes its paste options only on its own commands, and their Format first undoes
  // the newest step, which would now be this one
  if (injector.has(ISheetClipboardService))
    injector.get(ISheetClipboardService).disposePasteOptionsCache()
}

/**
 * Univer's Paste Special › Formats (the ribbon's Formatting Only, the context menu, the
 * paste options popup) writes style-only cells with set-range-values. Univer offers no
 * way into its hook, so ours wraps it at the first paste (sheets-ui registers it only
 * once the grid has rendered): the style writes become the replay mutation, and Univer's
 * two whole-cell undo snapshots become one style undo. Its merge mutations stay as they are.
 */
export function installFormulaSafeFormatPaste(runtime: UniverRuntime): IDisposable {
  const clipboard = runtime.univer.__getInjector().get(ISheetClipboardService)
  const wrap = () => {
    const hook = clipboard
      .getClipboardHooks()
      .find((h) => h.id === PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_FORMAT)
    const paste = hook?.onPasteCells
    if (!hook || !paste || wrapped.has(hook)) return true
    wrapped.add(hook)
    hook.onPasteCells = (...args) => {
      const { redos, undos } = paste.apply(hook, args)
      const writes = redos.filter((mutation) => mutation.id === SET_RANGE_VALUES_MUTATION)
      if (writes.length === 0) return { redos, undos }
      // the hook writes styles only, all on the target's sheet
      const { unitId, subUnitId } = writes[0]!.params as ReplayParams
      const cells: Cells = {}
      for (const { params } of writes)
        for (const [row, columns] of Object.entries((params as ReplayParams).cellValue))
          Object.assign((cells[+row] ??= {}), columns)
      preserveStyleReplay(runtime, redos)
      return {
        redos,
        undos: [
          ...styleUndo(runtime, unitId, subUnitId, cells),
          ...undos.filter((mutation) => mutation.id !== SET_RANGE_VALUES_MUTATION),
        ],
      }
    }
    return true
  }
  return clipboard.addClipboardHook({ id: 'gladoffice-formula-safe-format', onBeforePaste: wrap })
}
