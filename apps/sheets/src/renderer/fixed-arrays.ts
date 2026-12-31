// SPDX-License-Identifier: Apache-2.0
// An array formula with a fixed area, {=B2:B4*2} in F1:F3 (docs/spec/editors/spreadsheet.md, Held
// values). Univer would let it spill, blocked by the cells it stands in. Here its first cell gives
// each cell of the area its result, as if that had a formula of its own: the others stay held.
import {
  ICommandService,
  type ICellData,
  type IRange,
  type Nullable,
  type Worksheet,
} from '@univerjs/core'
import {
  ErrorType,
  ErrorValueObject,
  IDependencyManagerService,
  IFormulaRuntimeService,
  NumberValueObject,
  type ArrayValueObject,
  type BaseReferenceObject,
  type BaseValueObject,
  type FormulaRuntimeService,
  type FunctionVariantType,
} from '@univerjs/engine-formula'
import { parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { WorkbookCellEdit } from '../shared/desktop-api'
import { START_MUTATION } from './calc-options'
import { journalCellContentAt } from './edit-journal'
import { plainCellValue } from './edit-journal-cells'
import { fileFormulaAt, keptFormulaAt } from './file-cells'
import { hold, isArrayResult, isHeld, withoutHold } from './held-cells'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

type At = readonly [sheetId: string, row: number, column: number]

/** The other cells of an array as they were before it was computed. */
export function valuesBefore(sheet: Worksheet, area: IRange): [number, number, ICellData][] {
  return cellsOf(area).flatMap(([row, column]) => {
    const cell = sheet.getCellRaw(row, column)
    if (!cell || !isHeld(cell) || !isArrayResult(cell)) return []
    const { custom } = hold({ custom: withoutHold(cell) })
    return [[row, column, { ...(cell.custom!.inArray as ICellData), custom: custom! }]]
  })
}

/** The area of the array whose first cell is here now; undefined for any other cell. */
export function areaAt(state: LazyWorkbookState, ...at: At): IRange | undefined {
  const ref = fileFormulaAt(state, ...at, state.fixedArrays)?.replace(/\$/g, '')
  if (!ref || !/^[A-Z]+\d+(?::[A-Z]+\d+)?$/.test(ref) || !keptFormulaAt(state, ...at))
    return undefined
  const area = parseRange(ref)
  return area.startRow === at[1] && area.startColumn === at[2] ? area : undefined
}

function cellsOf({ startRow, endRow, startColumn, endColumn }: IRange): [number, number][] {
  const cells: [number, number][] = []
  for (let row = startRow; row <= endRow; row += 1)
    for (let column = startColumn; column <= endColumn; column += 1) cells.push([row, column])
  return cells
}

/** The result for each cell of an area, as Excel fits it: one row or column goes for all, what is
 *  over is cut off, what is missing is #N/A. */
function fitted(result: FunctionVariantType): (row: number, column: number) => BaseValueObject {
  const array = result.isReferenceObject()
    ? (result as BaseReferenceObject).toArrayValueObject()
    : (result as BaseValueObject).isArray()
      ? (result as ArrayValueObject)
      : undefined
  if (!array) return () => result as BaseValueObject
  const [rows, columns] = [array.getRowCount(), array.getColumnCount()]
  return (row, column) => {
    const [r, c] = [rows === 1 ? 0 : row, columns === 1 ? 0 : column]
    if (r >= rows || c >= columns) return ErrorValueObject.create(ErrorType.NA)
    const value = array.get(r, c)
    return !value || value.isNull() ? NumberValueObject.create(0) : value
  }
}

export function installFixedArrays(
  runtime: UniverRuntime,
  stateRef: { readonly current: LazyWorkbookState | null },
): void {
  const injector = runtime.univer.__getInjector()
  let known = new Map<string, IRange | undefined>()
  injector.get(ICommandService).beforeCommandExecuted(({ id }) => {
    if (id === START_MUTATION) known = new Map()
  })
  const areaNow = (...at: At) => {
    const state = stateRef.current
    if (!state?.formulaMode || !state.fixedArrays.size) return undefined
    const key = at.join(':')
    if (!known.has(key)) known.set(key, areaAt(state, ...at))
    return known.get(key)
  }

  // what reads any cell of the area waits for its first one
  const dependencies = injector.get(IDependencyManagerService)
  const { searchDependency } = dependencies
  dependencies.searchDependency = function (ranges, ...rest) {
    const wide = ranges.map((one) => {
      const { startRow, endRow, startColumn, endColumn } = one.range
      const isCell = startRow === endRow && startColumn === endColumn
      const area = isCell && areaNow(one.sheetId, startRow, startColumn)
      return area ? { ...one, range: area } : one
    })
    return searchDependency.call(this, wide, ...rest)
  }

  // the interface leaves out the size of the formula's sheet, which `setCurrent` asks for
  const service = injector.get(IFormulaRuntimeService) as FormulaRuntimeService
  const { setRuntimeData } = service
  service.setRuntimeData = function (result) {
    const { currentRow: top, currentColumn: left, currentSubUnitId: sheetId } = this
    const area = areaNow(sheetId, top, left)
    if (!area) return setRuntimeData.call(this, result)
    const size = [this.currentRowCount, this.currentColumnCount] as const
    const sheet = runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(sheetId)?.getSheet()
    const valueAt = fitted(result)
    // the save keeps the file's value of a one-cell array
    const isSeveral = area.endRow > top || area.endColumn > left
    try {
      for (const [row, column] of cellsOf(area)) {
        const isFirst = row === top && column === left
        const old = sheet?.getCellRaw(row, column)
        if (!isFirst && isTaken(stateRef.current!, old, sheetId, row, column)) continue
        this.setCurrent(row, column, ...size, sheetId, this.currentUnitId)
        setRuntimeData.call(this, valueAt(row - top, column - left))
        const cell = this.getUnitData()[this.currentUnitId]?.[sheetId]?.getValue(row, column)
        const before = old?.custom?.inArray ?? { v: old?.v ?? null, t: old?.t ?? null }
        const custom = { ...old?.custom, inArray: before }
        if (cell && isSeveral) cell.custom = isFirst ? custom : hold({ custom }).custom!
      }
    } finally {
      this.setCurrent(top, left, ...size, sheetId, this.currentUnitId)
    }
  }
}

/** Whether another content than a result stands here, written or moved, which an array leaves. */
const isTaken = (state: LazyWorkbookState, cell: Nullable<ICellData>, ...at: At): boolean =>
  journalCellContentAt(state.editJournal, ...at).found ||
  !!fileFormulaAt(state, ...at) ||
  (!isHeld(cell) && (!!cell?.p || !!cell?.f || (cell?.v ?? null) !== null))

/** For the save: what stands in the areas of arrays that have lost cells to something else. In the
 *  file such an array has its first cell only, and the others have contents of their own. */
export function brokenArrayValues(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
): WorkbookCellEdit[] {
  if (!state.formulaMode || !state.fixedArrays.size) return []
  return (runtime.univerAPI.getActiveWorkbook()?.getSheets() ?? []).flatMap((sheet) => {
    const sheetId = sheet.getSheetId()
    const whole = new Set<string>()
    const contents: WorkbookCellEdit[] = []
    const results: WorkbookCellEdit[] = []
    const edit = (row: number, column: number, cell: Nullable<ICellData>): WorkbookCellEdit => ({
      ...{ sheetId, row, column, writeValue: true },
      value: (cell?.p
        ? cell.p.body?.dataStream.replace(/\r\n$/, '')
        : plainCellValue(cell?.v, cell?.t)) as WorkbookCellEdit['value'],
    })
    const cells = sheet.getSheet().getCellMatrix()
    cells.forValue((row, column, cell) => {
      if (!isArrayResult(cell) && !isHeld(cell)) return
      const area = areaAt(state, sheetId, row, column)
      const all = area ? cellsOf(area) : []
      const taken = all
        .slice(1)
        .filter((at) => isTaken(state, cells.getValue(...at), sheetId, ...at))
      if (taken.length === 0) for (const at of all) whole.add(at.join(':'))
      for (const [r, c] of taken) {
        // what the journal has is saved from there; this was moved here
        if (journalCellContentAt(state.editJournal, sheetId, r, c).found) continue
        const own = cells.getValue(r, c)
        const formula = own?.f ?? fileFormulaAt(state, sheetId, r, c)
        contents.push({ ...edit(r, c, own), ...(formula && { value: null, formula }) })
      }
      if (isArrayResult(cell) && isHeld(cell)) results.push(edit(row, column, cell))
    })
    return [...contents, ...results.filter(({ row, column }) => !whole.has(`${row}:${column}`))]
  })
}
