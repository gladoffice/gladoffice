// SPDX-License-Identifier: Apache-2.0
// The cells a spill has left when it got smaller or was blocked (docs/spec/editors/spreadsheet.md,
// Held values). Univer clears them only after the calculation: a formula that read them with others,
// `SUM(F1:F9)`, still counted what was there, and one that read them alone was not computed.
import {
  CellValueType,
  ObjectMatrix,
  Rectangle,
  type ICellData,
  type IRange,
  type Nullable,
} from '@univerjs/core'
import {
  BaseReferenceObject,
  ICalculateFormulaService,
  IFormulaCurrentConfigService,
  IFormulaRuntimeService,
  type ArrayValueObject,
} from '@univerjs/engine-formula'
import type { UniverRuntime } from './univer-state'

type SpillsOf = (
  unitId: string,
  sheetId: string,
  seen: (row: number, column: number, before: IRange) => void,
) => void

/** The arrays computed in the running calculation, with the area each had before it. */
let computedSpills: SpillsOf | undefined

const dataOf = BaseReferenceObject.prototype.getCellData
BaseReferenceObject.prototype.getCellData = function (row, column) {
  const cell = dataOf.call(this, row, column)
  const old = cell && this.getCurrentActiveArrayFormulaCellData()?.getValue(row, column)
  if (!old || cell !== old) return cell
  let isLeft = false
  const here = { startRow: row, endRow: row, startColumn: column, endColumn: column }
  computedSpills?.(this.getUnitId(), this.getSheetId(), (_row, _column, before) => {
    isLeft ||= Rectangle.contains(before, here)
  })
  return isLeft ? this.getCurrentActiveSheetData()?.cellData.getValue(row, column) : cell
}

/** A step of Univer's, which its types keep private: what the arrays just computed make dirty. */
interface AfterArrays {
  _getArrayFormulaDirtyRangeAndExcludedRange(...of: unknown[]): {
    dirtyRanges: { unitId: string; sheetId: string; range: IRange }[]
    excludedCell: Record<string, Record<string, ObjectMatrix<boolean>>>
  }
}

export function installSpillReads(runtime: UniverRuntime): { dispose(): void } {
  const injector = runtime.univer.__getInjector()
  const config = injector.get(IFormulaCurrentConfigService)
  const results = injector.get(IFormulaRuntimeService)
  computedSpills = (unitId, sheetId, seen) => {
    const computed = results.getUnitData()[unitId]?.[sheetId]
    if (!computed) return
    new ObjectMatrix(config.getArrayFormulaRange()[unitId]?.[sheetId] ?? {}).forValue(
      (row, column, before) => {
        if (before && computed.getValue(row, column)) seen(row, column, before)
      },
    )
  }
  const engine = injector.get(ICalculateFormulaService) as unknown as AfterArrays
  const { _getArrayFormulaDirtyRangeAndExcludedRange: dirtied } = engine
  engine._getArrayFormulaDirtyRangeAndExcludedRange = function (...of) {
    const found = dirtied.apply(this, of)
    for (const [unitId, sheets] of Object.entries(config.getArrayFormulaRange()))
      for (const sheetId of Object.keys(sheets ?? {}))
        computedSpills?.(unitId, sheetId, (row, column, range) => {
          found.dirtyRanges.push({ unitId, sheetId, range })
          const excluded = ((found.excludedCell[unitId] ??= {})[sheetId] ??= new ObjectMatrix())
          excluded.setValue(row, column, true)
        })
    return found
  }
  // a blocked array writes "" into cells of its area that have a format only, and they then stand
  // before its results once nothing blocks it any more
  const { setRuntimeData } = results
  results.setRuntimeData = function (result) {
    const isMany = result.isReferenceObject() || (result.isValueObject() && result.isArray())
    if (!isMany) return setRuntimeData.call(this, result)
    const { currentUnitId: unitId, currentSubUnitId: sheetId, currentRow, currentColumn } = this
    const { startRow, endRow, startColumn, endColumn } = (
      result as BaseReferenceObject | ArrayValueObject
    ).getRangePosition()
    const inSheet = config.getUnitData()[unitId]?.[sheetId]?.cellData
    const empty: [row: number, column: number, cell: ICellData][] = []
    for (let row = currentRow; row <= currentRow + endRow - startRow; row += 1)
      for (
        let column = currentColumn;
        column <= currentColumn + endColumn - startColumn;
        column += 1
      ) {
        const cell = inSheet?.getValue(row, column)
        if (cell && (cell.v ?? null) === null) empty.push([row, column, cell])
      }
    setRuntimeData.call(this, result)
    const computed = this.getUnitData()[unitId]?.[sheetId]
    for (const [row, column, cell] of empty) {
      if (cell.v !== '') continue
      // null would hide the result of an array here
      delete cell.v
      computed?.realDeleteValue(row, column)
    }
    // an empty cell among the results is 0, as in Excel; `=A1` alone is no array
    if (result.isReferenceObject() && startRow === endRow && startColumn === endColumn) return
    const spilled = this.getRuntimeArrayFormulaCellData()[unitId]?.[sheetId]
    const asZero = (value: Nullable<ICellData>) => {
      if (value && value.v === null) Object.assign(value, { v: 0, t: CellValueType.NUMBER })
    }
    asZero(computed?.getValue(currentRow, currentColumn))
    for (let row = currentRow; row <= currentRow + endRow - startRow; row += 1)
      for (let at = startColumn; at <= endColumn; at += 1)
        asZero(spilled?.getValue(row, currentColumn + at - startColumn))
  }
  return {
    dispose() {
      computedSpills = undefined
    },
  }
}
