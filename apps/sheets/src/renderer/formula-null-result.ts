// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// What a cell gets of the engine's result (docs/spec/editors/spreadsheet.md, Own row).
import {
  BaseReferenceObject,
  ErrorType,
  ErrorValueObject,
  IFormulaRuntimeService,
  NullValueObject,
  NumberValueObject,
  type ArrayValueObject,
  type BaseValueObject,
} from '@univerjs/engine-formula'
import type { IRange } from '@univerjs/core'
import { isOrdinaryFormula } from './file-cells'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

/**
 * An empty result is 0, as in Excel. The engine does so itself only for a bare `=H19` on a missing
 * cell: an empty one that came through a function (IFERROR, IF, CHOOSE…), or a cleared one, would
 * leave a blank. Only the result counts: `=IFERROR(H19,"NA")&""` still joins the emptiness.
 */
export function coerceNullResult<T>(variant: T): T | NumberValueObject {
  const value = variant as Partial<BaseReferenceObject> | null | undefined
  const range = value?.isReferenceObject?.() ? value.getRangePosition!() : undefined
  const isOne = range?.startRow === range?.endRow && range?.startColumn === range?.endColumn
  // a reference to several cells spills
  const cell = (range ? isOne && value!.getFirstCell!() : value) as Partial<BaseValueObject> | null
  return cell?.isNull?.() && !cell.isArray?.() ? NumberValueObject.create(0) : variant
}

/** The ranges the running formula has read. */
let read: IRange[] = []
const asArray = BaseReferenceObject.prototype.toArrayValueObject
BaseReferenceObject.prototype.toArrayValueObject = function (useCache) {
  read.push(this.getRangePosition())
  return asArray.call(this, useCache)
}

/** Of the results of a column or a row the one that comes from the formula's own row or column. */
function ownResult(results: BaseReferenceObject | ArrayValueObject, row: number, column: number) {
  const span = ({ startRow, endRow, startColumn, endColumn }: IRange) =>
    [endRow - startRow, endColumn - startColumn] as const
  const [rows, columns] = span(results.getRangePosition())
  const from = results.isReferenceObject()
    ? [results.getRangePosition()]
    : read.filter((range) => String(span(range)) === String([rows, columns]))
  const places = new Set(
    from.map(({ startRow, startColumn }) => (rows ? row - startRow : column - startColumn)),
  )
  if (!rows && !columns) return results
  // Excel takes one of a block, or of ranges in different rows, by rules we do not have
  if ((rows && columns) || places.size !== 1) throw new Error('no own row')
  const [at] = [...places] as [number]
  if (at < 0 || at > (rows || columns)) return ErrorValueObject.create(ErrorType.VALUE)
  const cells = results.isReferenceObject()
    ? (results as BaseReferenceObject).toArrayValueObject()
    : (results as ArrayValueObject)
  return (rows ? cells.get(at, 0) : cells.get(0, at)) ?? NullValueObject.create()
}

/** An empty result is 0, and a formula the file has for one cell takes of a column the cell in its
 *  own row: `Price*2`. */
export function installFormulaResults(
  runtime: UniverRuntime,
  stateRef: { readonly current: LazyWorkbookState | null },
): void {
  const service = runtime.univer.__getInjector().get(IFormulaRuntimeService)
  const { setCurrent, setRuntimeData } = service
  service.setCurrent = function (...at) {
    read = []
    setCurrent.apply(this, at)
  }
  service.setRuntimeData = function (result) {
    const at = [this.currentSubUnitId, this.currentRow, this.currentColumn] as const
    const isMany = result.isReferenceObject() || (result.isValueObject() && result.isArray())
    const own =
      isMany && stateRef.current && isOrdinaryFormula(stateRef.current, ...at)
        ? ownResult(result as BaseReferenceObject | ArrayValueObject, at[1], at[2])
        : result
    setRuntimeData.call(this, coerceNullResult(own))
  }
}
