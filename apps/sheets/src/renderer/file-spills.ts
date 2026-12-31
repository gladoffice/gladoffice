// SPDX-License-Identifier: Apache-2.0
// A dynamic array of the file, held with its results until the first edit, is handed to Univer then
// as if Univer had spilled it: the results stay until what they read changes, and the area may grow
// or shrink (docs/spec/editors/spreadsheet.md, Held values).
import {
  ICommandService,
  ObjectMatrix,
  Rectangle,
  type ICellData,
  type IRange,
  type IUnitRange,
  type Worksheet,
} from '@univerjs/core'
import { FormulaDataModel } from '@univerjs/engine-formula'
import { SetRangeValuesMutation } from '@univerjs/sheets'
import { parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { START_MUTATION } from './calc-options'
import { journalSize } from './edit-journal'
import { fileFormulaAt, inArrayAt } from './file-cells'
import { indexedFormulaText } from './formula-view'
import { isHeld, withoutHold } from './held-cells'
import { nameNow } from './moved-file-state'
import { holdFormulas } from './univer-sync/lazy-window'
import { journalSuppression, type LazyWorkbookState, type UniverRuntime } from './univer-state'

type Place = readonly [row: number, column: number, cell: ICellData]

const hasDynamicArrays = ({ arrayFormulas, fixedArrays }: LazyWorkbookState): boolean =>
  [...arrayFormulas].some(([sheet, areas]) => areas.size > (fixedArrays.get(sheet)?.size ?? 0))

const cellRange = (row: number, column: number): IRange => ({
  ...{ startRow: row, endRow: row, startColumn: column, endColumn: column },
})

const sizeOf = ({ startRow, endRow, startColumn, endColumn }: IRange) =>
  (endRow - startRow + 1) * (endColumn - startColumn + 1)

/** What the formula of a held dynamic array says, when the engine computes it as Excel does. */
function computable(
  state: LazyWorkbookState,
  sheetId: string,
  [row, column, { v }]: Place,
): string | undefined {
  const at = [state, sheetId, row, column] as const
  if (!fileFormulaAt(...at, state.arrayFormulas) || fileFormulaAt(...at, state.fixedArrays)) return
  const formula = indexedFormulaText(...at)
  // asked as of an array of several cells whose area is kept: that it may change is seen to here
  const asked = { row, column, formula, value: v as string, arrayRef: 'A1:A2', arrayFixed: true }
  const [answer] = formula ? holdFormulas(state, nameNow(state, sheetId), [asked as never]) : []
  return answer?.held ? undefined : formula
}

/** Hands over the arrays of a sheet; the first cells of those to be computed at once. */
function handOver(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  unitId: string,
  sheet: Worksheet,
): IRange[] {
  const sheetId = sheet.getSheetId()
  const injector = runtime.univer.__getInjector()
  const model = injector.get(FormulaDataModel)
  const held: Place[] = []
  sheet.getCellMatrix().forValue((row, column, cell) => {
    if (cell && isHeld(cell)) held.push([row, column, cell])
  })
  if (held.length === 0) return []
  const cells = new ObjectMatrix<ICellData>()
  const areas = new ObjectMatrix<IRange>()
  const results = new ObjectMatrix<ICellData>()
  const dirty: IRange[] = []
  /** `from`: where in `held`, which goes row by row, the results can begin. */
  const clear = (row: number, column: number, from = 0) => {
    const follows = inArrayAt(state, sheetId, row, column)
    const mine: Place[] = []
    const others = follows ? inFile(state, sheetId, row, column) - 1 : 0
    for (let at = from; at < held.length && mine.length < others; at += 1) {
      const [r, c] = held[at]!
      if (r >= row && c >= column && (r > row || c > column) && follows!(r, c)) mine.push(held[at]!)
    }
    for (const [r, c] of mine) cells.setValue(r, c, { v: null, t: null, custom: null })
    return mine
  }
  for (const [index, place] of held.entries()) {
    const [row, column, cell] = place
    const f = cell.f ? undefined : computable(state, sheetId, place)
    if (!f) continue
    cells.setValue(row, column, { f, custom: withoutHold(cell) })
    const all = [place, ...clear(row, column, index + 1)]
    const area = Rectangle.union(...all.map(([r, c]) => cellRange(r, c)))
    const isWhole =
      all.length === sizeOf(area) && inFile(state, sheetId, row, column) === all.length
    // what was in the way may have gone, and that is nothing the formula reads
    if (!isWhole || cell.v === '#SPILL!') {
      dirty.push(cellRange(row, column))
      continue
    }
    areas.setValue(row, column, area)
    for (const [r, c, { v, t }] of all) results.setValue(r, c, { v: v ?? null, t: t ?? null })
  }
  // an Undo puts results of the file back under an array that was handed over
  new ObjectMatrix(model.getArrayFormulaRange()[unitId]?.[sheetId] ?? {}).forValue(
    (row, column) => {
      if (clear(row, column).length > 0) dirty.push(cellRange(row, column))
    },
  )
  if (!cells.hasValue()) return []
  const params = { unitId, subUnitId: sheetId, cellValue: cells.getMatrix() }
  injector.get(ICommandService).syncExecuteCommand(SetRangeValuesMutation.id, params)
  // after the write, which takes from the model what stood in its cells
  model.mergeArrayFormulaCellData({ [unitId]: { [sheetId]: results } } as never)
  model.mergeArrayFormulaRange({ [unitId]: { [sheetId]: areas.getMatrix() } })
  return dirty
}

/** How many cells the array has in the file; Infinity when its range cannot be told. */
function inFile(state: LazyWorkbookState, ...at: [string, number, number]): number {
  const ref = fileFormulaAt(state, ...at, state.arrayFormulas)
  if (!ref) return Infinity
  return ref.includes(':') ? sizeOf(parseRange(ref.replace(/\$/g, ''))) : 1
}

export function installFileSpills(
  runtime: UniverRuntime,
  stateRef: { readonly current: LazyWorkbookState | null },
): void {
  const commands = runtime.univer.__getInjector().get(ICommandService)
  let edited: LazyWorkbookState | undefined
  commands.beforeCommandExecuted(({ id, params }) => {
    const state = stateRef.current
    const book = runtime.univerAPI.getActiveWorkbook()
    if (id !== START_MUTATION || !book || !state?.formulaMode || !hasDynamicArrays(state)) return
    // an Undo of the only edit empties the journal, and may put results of the file back
    if (journalSize(state.editJournal) === 0 && edited !== state) return
    edited = state
    const unitId = book.getId()
    const { active } = journalSuppression
    journalSuppression.active = true
    try {
      const dirty = book.getSheets().flatMap((sheet): IUnitRange[] => {
        const ranges = handOver(runtime, state, unitId, sheet.getSheet())
        return ranges.map((range) => ({ unitId, sheetId: sheet.getSheetId(), range }))
      })
      // Univer drops the writes that come while a calculation starts
      ;((params as { dirtyRanges?: IUnitRange[] }).dirtyRanges ??= []).push(...dirty)
    } finally {
      journalSuppression.active = active
    }
  })
}
