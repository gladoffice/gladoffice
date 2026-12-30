// SPDX-License-Identifier: Apache-2.0
// The formulas of held cells for who asks the grid (docs/spec/editors/spreadsheet.md, Held values).
// A copy of a held cell is its formula, as Excel copies it, and is not held: where it goes the file
// has nothing.
import {
  ICommandService,
  IUndoRedoService,
  IUniverInstanceService,
  ObjectMatrix,
  UniverInstanceType,
  type ICellData,
  type IRange,
  type Workbook,
} from '@univerjs/core'
import { FormulaDataModel } from '@univerjs/engine-formula'
import {
  AUTO_FILL_APPLY_TYPE,
  IAutoFillService,
  SetRangeValuesCommand,
  SetRangeValuesMutation,
  SetRangeValuesUndoMutationFactory,
  SheetInterceptorService,
  type ISetRangeValuesMutationParams,
} from '@univerjs/sheets'
import { ISheetClipboardService, type ISheetClipboardHook } from '@univerjs/sheets-ui'
import { inArrayAt } from './file-cells'
import { indexedFormulaText } from './formula-view'
import { isHeld, withoutHold } from './held-cells'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

type StateRef = { readonly current: LazyWorkbookState | null }

const cellsOf = (runtime: UniverRuntime, unitId: string, sheetId: string) =>
  runtime.univer
    .__getInjector()
    .get(IUniverInstanceService)
    .getUnit<Workbook>(unitId, UniverInstanceType.UNIVER_SHEET)
    ?.getSheetBySheetId(sheetId)
    ?.getCellMatrix()

/** Shows held cells with their formula to who reads the grid itself, until the result is called. */
function lendFormulas(
  runtime: UniverRuntime,
  { current: state }: StateRef,
  { unitId, subUnitId }: { readonly unitId: string; readonly subUnitId: string },
  isIn: (row: number, column: number) => boolean,
): () => void {
  const cells = cellsOf(runtime, unitId, subUnitId)
  const lent: [row: number, column: number, cell: ICellData][] = []
  cells?.forValue((row, column, cell) => {
    if (isHeld(cell) && isIn(row, column)) lent.push([row, column, cell!])
  })
  for (const [row, column, cell] of lent) {
    const f = indexedFormulaText(state, subUnitId, row, column)
    cells!.setValue(row, column, { ...cell, custom: withoutHold(cell), ...(f ? { f } : {}) })
  }
  return () => {
    for (const [row, column, cell] of lent) cells!.setValue(row, column, cell)
  }
}

/** Whether results of an array of the file, more than its formula's own, stand in the range. */
export function holdsArrayResults(
  runtime: UniverRuntime,
  { current: state }: StateRef,
  { unitId, subUnitId }: { readonly unitId: string; readonly subUnitId: string },
  { startRow, endRow, startColumn, endColumn }: IRange,
): boolean {
  let found = false
  cellsOf(runtime, unitId, subUnitId)?.forValue((row, column, cell) => {
    const isIn = row >= startRow && row <= endRow && column >= startColumn && column <= endColumn
    found = isIn && isHeld(cell) && !indexedFormulaText(state, subUnitId, row, column)
    return !found
  })
  return found
}

/** Where the arrays of the file with more than one cell stand now on a sheet. */
export function arrayAreas(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  { unitId, subUnitId }: { readonly unitId: string; readonly subUnitId: string },
): IRange[] {
  const areas: IRange[] = []
  if (!state.arrayFormulas.size) return areas
  cellsOf(runtime, unitId, subUnitId)?.forValue((startRow, startColumn, cell) => {
    if (!cell?.f && !isHeld(cell)) return
    const follows = inArrayAt(state, subUnitId, startRow, startColumn)
    if (!follows) return
    let [endRow, endColumn] = [startRow, startColumn]
    while (follows(endRow + 1, startColumn)) endRow += 1
    while (follows(startRow, endColumn + 1)) endColumn += 1
    areas.push({ startRow, endRow, startColumn, endColumn })
  })
  return areas
}

function clearFollowers(runtime: UniverRuntime, { current: state }: StateRef, params: unknown) {
  const none = { redos: [], undos: [] }
  if (!state?.arrayFormulas.size) return none
  const { unitId, subUnitId, cellValue } = params as ISetRangeValuesMutationParams
  const cells = cellsOf(runtime, unitId, subUnitId)!
  const clear = new ObjectMatrix<ICellData>()
  new ObjectMatrix(cellValue).forValue((row, column) => {
    if (isHeld(cells.getValue(row, column))) return
    const follows = inArrayAt(state, subUnitId, row, column)
    if (!follows) return
    cells.forValue((r, c, old) => {
      if (isHeld(old) && follows(r, c)) clear.setValue(r, c, { v: null, p: null })
    })
  })
  if (!clear.hasValue()) return none
  // The save already clears the old results. Only the user's write is a journal edit.
  const redo = { unitId, subUnitId, cellValue: clear.getMatrix(), silent: true }
  const undo = runtime.univer.__getInjector().invoke(SetRangeValuesUndoMutationFactory, redo)
  const set = SetRangeValuesMutation.id
  return { redos: [{ id: set, params: redo }], undos: [{ id: set, params: undo }] }
}

// Paste and fill write mutations directly. By the end of the step only untouched followers are held.
function afterCopy(runtime: UniverRuntime, stateRef: StateRef) {
  const injector = runtime.univer.__getInjector()
  const step = injector.get(IUndoRedoService).pitchTopUndoElement()
  step?.redoMutations.forEach(({ id, params }) => {
    if (id !== SetRangeValuesMutation.id) return
    const { redos, undos } = clearFollowers(runtime, stateRef, params)
    for (const redo of redos) injector.get(ICommandService).syncExecuteCommand(redo.id, redo.params)
    step.redoMutations.push(...redos)
    step.undoMutations.push(...undos)
  })
}

export function heldCopyHook(runtime: UniverRuntime, stateRef: StateRef): ISheetClipboardHook {
  let end = () => {}
  return {
    id: 'gladoffice.held-copies',
    onBeforeCopy: (unitId, subUnitId, range: IRange) => {
      end = lendFormulas(
        runtime,
        stateRef,
        { unitId, subUnitId },
        (row, column) =>
          row >= range.startRow &&
          row <= range.endRow &&
          column >= range.startColumn &&
          column <= range.endColumn,
      )
    },
    onAfterCopy: () => end(),
    onAfterPaste: (ok) => {
      if (ok) afterCopy(runtime, stateRef)
    },
  }
}

export function installHeldFormulas(runtime: UniverRuntime, stateRef: StateRef): void {
  const injector = runtime.univer.__getInjector()
  injector.get(SheetInterceptorService).interceptCommand({
    getMutations({ id, params }) {
      return id === SetRangeValuesCommand.id
        ? clearFollowers(runtime, stateRef, params)
        : { redos: [], undos: [] }
    },
  })
  const model = injector.get(FormulaDataModel)
  const textAt = model.getFormulaStringByCell.bind(model)
  model.getFormulaStringByCell = (row, column, sheetId, unitId) => {
    const text = textAt(row, column, sheetId, unitId)
    // a large workbook holds every formula, and its readers ask the file themselves
    if (text || !stateRef.current?.formulaMode) return text
    return isHeld(cellsOf(runtime, unitId, sheetId)?.getValue(row, column))
      ? (indexedFormulaText(stateRef.current, sheetId, row, column) ?? null)
      : text
  }
  if (injector.has(ISheetClipboardService))
    injector.get(ISheetClipboardService).addClipboardHook(heldCopyHook(runtime, stateRef))
  // Univer reads what a fill copies in this hook, from the grid itself
  const fill = injector
    .get(IAutoFillService)
    .getAllHooks()
    .find(({ id }) => id === 'default')
  const read = fill?.onBeforeFillData
  if (!fill || !read) return
  fill.onBeforeSubmit = ({ unitId, subUnitId }, _, type, values) => {
    if (type !== AUTO_FILL_APPLY_TYPE.ONLY_FORMAT) return
    const cells = cellsOf(runtime, unitId, subUnitId)!
    new ObjectMatrix(values).forValue((row, column, cell) => {
      const old = cells.getValue(row, column)
      if (isHeld(old)) cell!.custom = old!.custom
    })
  }
  fill.onAfterFillData = () => afterCopy(runtime, stateRef)
  fill.onBeforeFillData = (location, direction) => {
    const [rows, columns] = [new Set(location.source.rows), new Set(location.source.cols)]
    const end = lendFormulas(
      runtime,
      stateRef,
      location,
      (row, column) => rows.has(row) && columns.has(column),
    )
    try {
      return read(location, direction)
    } finally {
      end()
    }
  }
}
