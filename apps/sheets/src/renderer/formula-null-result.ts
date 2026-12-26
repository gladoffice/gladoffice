// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// What the engine reads of a cell, and what a cell gets of its result (docs/spec/editors/spreadsheet.md,
// Own row, Numbers in Text cells and Empty texts).
import {
  ALL_IMPLEMENTED_FUNCTIONS,
  ArrayValueObject,
  BaseReferenceObject,
  BooleanValueObject,
  ErrorType,
  ErrorValueObject,
  IFormulaRuntimeService,
  NullValueObject,
  NumberValueObject,
  StringValueObject,
  type BaseValueObject,
} from '@univerjs/engine-formula'
import { CellValueType, type IRange } from '@univerjs/core'
import { isOrdinaryFormula } from './file-cells'
import { builtin } from './formula-functions'
import { isHeld } from './held-cells'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

/** A value, or the one cell of a reference or an array; false for several cells. */
function onlyCell(variant: unknown): Partial<BaseValueObject> | false | null | undefined {
  const value = variant as
    | (Pick<BaseReferenceObject, 'getFirstCell' | 'getRangePosition'> & {
        isReferenceObject?(): boolean
        isArray?(): boolean
      })
    | null
    | undefined
  if (!value?.isReferenceObject?.() && !value?.isArray?.()) return value as Partial<BaseValueObject>
  const { startRow, endRow, startColumn, endColumn } = value.getRangePosition()
  return startRow === endRow && startColumn === endColumn && value.getFirstCell()
}

/**
 * An empty result is 0, as in Excel. The engine does so itself only for a bare `=H19` on a missing
 * cell: an empty one that came through a function (IFERROR, IF, CHOOSE…), or a cleared one, would
 * leave a blank. Only the result counts: `=IFERROR(H19,"NA")&""` still joins the emptiness.
 */
export function coerceNullResult<T>(variant: T): T | NumberValueObject {
  // several cells spill; VLOOKUP gives an array of one
  const cell = onlyCell(variant)
  return cell && cell.isNull?.() ? NumberValueObject.create(0) : variant
}

/** The ranges the running formula has read. */
let read: IRange[] = []
/** Whether it is the row of a formula that stands above or below the table. */
function isBesideTable(reference: BaseReferenceObject): boolean {
  if (!reference.isTable()) return false
  const { startRow } = reference.getRangePosition()
  const { range } = (reference as unknown as { _tableData: { range: IRange } })._tableData
  return startRow <= range.startRow || startRow > range.endRow
}
const asArray = BaseReferenceObject.prototype.toArrayValueObject
BaseReferenceObject.prototype.toArrayValueObject = function (useCache) {
  read.push(this.getRangePosition())
  return isBesideTable(this)
    ? ArrayValueObject.createByArray([[ErrorType.VALUE]])
    : asArray.call(this, useCache)
}

const valueOf = BaseReferenceObject.prototype.getCellValueObject
BaseReferenceObject.prototype.getCellValueObject = function (cell) {
  const value = valueOf.call(this, cell)
  // Univer reads a number in a cell with the format Text as a text; in Excel the type decides
  return cell.t === CellValueType.NUMBER && value.isString()
    ? NumberValueObject.create(Number(cell.v))
    : value
}

const dataOf = BaseReferenceObject.prototype.getCellData
BaseReferenceObject.prototype.getCellData = function (row, column) {
  const cell = dataOf.call(this, row, column)
  if (cell?.v !== '' || cell.f) return cell
  // Univer takes "" for no content: right for a cell the user emptied, not for a literal or formula result
  const inSheet = this.getCurrentActiveSheetData()?.cellData.getValue(row, column)
  return cell === inSheet && !isHeld(cell) && cell.t !== CellValueType.FORCE_STRING
    ? cell
    : { ...cell, f: '=""' }
}

const compareText = StringValueObject.prototype.compare
StringValueObject.prototype.compare = function (other, ...how) {
  // beside a text an empty cell is "", where Univer has 0
  return compareText.call(this, other.isNull() ? StringValueObject.create('') : other, ...how)
}

const If = builtin(ALL_IMPLEMENTED_FUNCTIONS, 'IF').prototype as unknown as {
  _handleSingleObject(test: BaseValueObject, ...results: BaseValueObject[]): BaseValueObject
}
const choose = If._handleSingleObject
If._handleSingleObject = function (test, ...results) {
  if (!test.isString()) return choose.call(this, test, ...results)
  const at = ['TRUE', 'FALSE'].indexOf(`${test.getValue()}`.toUpperCase())
  return results[at] ?? ErrorValueObject.create(ErrorType.VALUE)
}

interface Lookup {
  equalSearch(
    value: BaseValueObject,
    among: ArrayValueObject,
    results: ArrayValueObject,
  ): BaseValueObject
}
for (const name of ['VLOOKUP', 'HLOOKUP']) {
  const lookup = builtin(ALL_IMPLEMENTED_FUNCTIONS, name).prototype as unknown as Lookup
  const { equalSearch } = lookup
  // an empty cell asks for 0, and is found by neither 0 nor "": Univer's MATCH knows, these do not
  lookup.equalSearch = function (asked, among, results) {
    const value = asked.isNull() ? NumberValueObject.create(0) : asked
    if (value.getValue() !== 0 && value.getValue() !== '')
      return equalSearch.call(this, value, among, results)
    const at = among.orderSearch(value, 0)
    if (!at || at instanceof ErrorValueObject) return at ?? ErrorValueObject.create(ErrorType.NA)
    return results.get(at.row, at.column) ?? NullValueObject.create()
  }
}

/** Stands for the criterion "=", which only a cell without a content meets; Univer reads it as "". */
const NO_CONTENT = '\uFDD2'
const asCriterion = (arg: BaseValueObject) => {
  const cell = onlyCell(arg)
  return cell && cell.isString?.() && cell.getValue!() === '='
    ? StringValueObject.create(NO_CONTENT)
    : arg
}

let inCriteria = false
for (const name of 'COUNTIF COUNTIFS SUMIF SUMIFS AVERAGEIF AVERAGEIFS MAXIFS MINIFS'.split(' ')) {
  const { prototype } = builtin(ALL_IMPLEMENTED_FUNCTIONS, name)
  const { calculate } = prototype
  const criteria = /^COUNT|IF$/.test(name) ? 1 : 0
  prototype.calculate = function (...args: BaseValueObject[]) {
    // Univer rejects a deleted range as the wrong argument type before propagating its error.
    // An error as the criterion is something to look for.
    const deleted = args.find(
      (arg, at) =>
        !(at && at % 2 === criteria) &&
        arg instanceof ErrorValueObject &&
        arg.getValue() === ErrorType.REF,
    )
    if (deleted) return deleted
    inCriteria = true
    try {
      return calculate.apply(
        this,
        args.map((arg, at) => (at && at % 2 === criteria ? asCriterion(arg) : arg)),
      )
    } finally {
      inCriteria = false
    }
  }
}

const compareAll = ArrayValueObject.prototype.compare
ArrayValueObject.prototype.compare = function (criterion, operator, ...how) {
  const asked = inCriteria && criterion.isString() ? criterion.getValue() : null
  const isNoContent = asked === NO_CONTENT
  const [text, by] = isNoContent ? ['', StringValueObject.create('')] : [asked, criterion]
  const result = compareAll.call(this, by, operator, ...how) as ArrayValueObject
  if ((text !== '' && text !== '*') || !/^(=|<>)$/.test(operator)) return result
  // for "=", "<>" and "*" a formula's "" is a content and a text; Univer takes it for a blank
  const matches = BooleanValueObject.create(!isNoContent && (text === '' || operator === '='))
  const { mapValue } = result
  result.mapValue = (each) =>
    mapValue.call(result, (value, row, column) => {
      const cell = this.get(row, column)
      if (cell?.isString() && cell.getValue() === '') return matches
      return isNoContent ? value : each(value, row, column)
    })
  return result
}

/** Of the results of a column or a row the one that comes from the formula's own row or column. */
function ownResult(results: BaseReferenceObject | ArrayValueObject, row: number, column: number) {
  const { startRow, endRow, startColumn, endColumn } = results.getRangePosition()
  const [rows, columns] = [endRow - startRow, endColumn - startColumn]
  if (!rows && !columns) return results
  const from = results.isReferenceObject() ? [results.getRangePosition()] : read
  const lines = from.map((of) => (rows ? [of.startRow, of.endRow] : [of.startColumn, of.endColumn]))
  // Excel takes one of a block, or of ranges in different rows, by rules we do not have
  if ((rows && columns) || new Set(lines.map(String)).size !== 1) throw new Error('no own row')
  const at = (rows ? row : column) - lines[0]![0]!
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
    if (result.isReferenceObject() && isBesideTable(result as BaseReferenceObject))
      return setRuntimeData.call(this, ErrorValueObject.create(ErrorType.VALUE))
    const at = [this.currentSubUnitId, this.currentRow, this.currentColumn] as const
    const isMany = result.isReferenceObject() || (result.isValueObject() && result.isArray())
    const own =
      isMany && stateRef.current && isOrdinaryFormula(stateRef.current, ...at)
        ? ownResult(result as BaseReferenceObject | ArrayValueObject, at[1], at[2])
        : result
    setRuntimeData.call(this, coerceNullResult(own))
  }
}
