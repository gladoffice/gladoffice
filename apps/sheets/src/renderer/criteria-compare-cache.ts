// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * COUNTIF/SUMIFS-family criteria compares reuse the inverted-index cache
 * once a column has been compared before. The cached '=' fast path
 * materializes only exact-key matches, and the number-sensitive repair pass
 * (filterSameValueObjectResult) maps only materialized slots — so a criteria
 * Univer coerced to a number ("2026-06" → date serial 46174) matches nothing
 * on a text column from the second evaluation on: the first SUMIFS in a
 * budget sheet is right and every later one is 0. Force the dense compare
 * path whenever a non-string '=' criteria meets a column whose cache holds
 * string keys; same-type compares keep the cache fast path.
 *
 * For every other operator the cache compares each distinct value of the column,
 * however few cells are asked: 10,000 rows of =IF(A1>5,…) took 100 million
 * comparisons. Fewer cells than values are compared directly.
 */
import {
  ArrayValueObject,
  BooleanValueObject,
  CELL_INVERTED_INDEX_CACHE,
  ERROR_TYPE_SET,
  type BaseValueObject,
  type compareToken,
} from '@univerjs/engine-formula'

type BatchOperatorValue = (
  this: SheetArrayLike,
  valueObject: BaseValueObject,
  column: number,
  result: BaseValueObject[][],
  batchOperatorType: unknown,
  operator?: compareToken,
  isCaseSensitive?: boolean,
) => void

interface SheetArrayLike {
  getValueOrDefault(row: number, column: number): BaseValueObject | null | undefined
  getUnitId(): string
  getSheetId(): string
  getCurrentRow(): number
  getCurrentColumn(): number
  getRowCount(): number
}

interface InvertedIndexCacheLike {
  canUseCache(
    unitId: string,
    sheetId: string,
    column: number,
    startRow: number,
    endRow: number,
  ): unknown
  getCellValuePositions(
    unitId: string,
    sheetId: string,
    column: number,
  ): ReadonlyMap<unknown, ReadonlySet<number>> | null | undefined
}

const keysOf = (cache: InvertedIndexCacheLike, array: SheetArrayLike, column: number) =>
  cache.getCellValuePositions(
    array.getUnitId(),
    array.getSheetId(),
    column + array.getCurrentColumn(),
  )

/// The cache writes every text in lower case, so `#VALUE!` came out of it as a text, greater than
/// any number: the first =D1>5 said the error, the next one TRUE.
const ERROR_KEYS = Array.from(ERROR_TYPE_SET, (error) => error.toLowerCase())

/** The rows of `array` that hold an error, as far as the cache knows the column. */
function errorRows(cache: InvertedIndexCacheLike, array: SheetArrayLike, column: number) {
  const keyed = keysOf(cache, array, column)
  const from = array.getCurrentRow()
  const count = array.getRowCount()
  return ERROR_KEYS.flatMap((key) => {
    const rows = keyed?.get(key)
    if (!rows) return []
    // whichever is shorter: a sheet of errors and single cells, or one error in a long column
    return rows.size > count
      ? [...Array(count).keys()].filter((at) => rows.has(at + from))
      : [...rows].map((row) => row - from).filter((at) => at >= 0 && at < count)
  })
}

/// Keys are only ever added to a column's cache map (clear() replaces the
/// map object), so a verdict memoized by map identity stays valid until the
/// key count changes — a filled-down COUNTIF over an all-number column must
/// not rescan every distinct key per cell.
const stringKeyVerdicts = new WeakMap<object, { size: number; hasStringKey: boolean }>()

function cacheHoldsStringKeys(
  cache: InvertedIndexCacheLike,
  array: SheetArrayLike,
  column: number,
): boolean {
  const keyed = keysOf(cache, array, column)
  if (!keyed) return false
  const memo = stringKeyVerdicts.get(keyed)
  if (memo && memo.size === keyed.size) return memo.hasStringKey
  let hasStringKey = false
  for (const key of keyed.keys()) {
    // Error literals are stored as strings too but never coerce to numbers.
    if (typeof key === 'string' && !ERROR_KEYS.includes(key)) {
      hasStringKey = true
      break
    }
  }
  stringKeyVerdicts.set(keyed, { size: keyed.size, hasStringKey })
  return hasStringKey
}

const compareLogical = BooleanValueObject.prototype.compareBy
BooleanValueObject.prototype.compareBy = function (value, operator) {
  // every number and text differs from a logical value; Univer says no
  return operator === '<>' && typeof value !== 'boolean'
    ? BooleanValueObject.create(true)
    : compareLogical.call(this, value, operator)
}

export function installCriteriaCompareCacheFix(): { dispose(): void } {
  const proto = ArrayValueObject.prototype as unknown as Record<
    '_batchOperatorValue',
    BatchOperatorValue | undefined
  >
  const original = proto._batchOperatorValue
  // Renamed upstream: degrade to stock behavior — repeat compares on mixed
  // columns would regress again, but nothing crashes.
  if (typeof original !== 'function') return { dispose() {} }
  const cache = CELL_INVERTED_INDEX_CACHE as unknown as InvertedIndexCacheLike
  const patched: BatchOperatorValue = function (
    valueObject,
    column,
    result,
    batchOperatorType,
    operator,
    isCaseSensitive,
  ) {
    if (
      operator &&
      (valueObject.isError() ||
        (operator === '='
          ? !valueObject.isString() && cacheHoldsStringKeys(cache, this, column)
          : (keysOf(cache, this, column)?.size ?? 0) > this.getRowCount()))
    ) {
      const canUseCache = cache.canUseCache
      cache.canUseCache = () => ({ rowsInCache: [], rowsNotInCache: [] })
      try {
        return original.call(
          this,
          valueObject,
          column,
          result,
          batchOperatorType,
          operator,
          isCaseSensitive,
        )
      } finally {
        cache.canUseCache = canUseCache
      }
    }
    original.call(this, valueObject, column, result, batchOperatorType, operator, isCaseSensitive)
    if (!operator) return
    for (const at of errorRows(cache, this, column)) {
      const cell = this.getValueOrDefault(at, column)
      if (cell?.isError()) (result[at] ??= [])[column] = cell
    }
    // the cache has one key for the text "100" and the number 100
    const isNumberText = (of: BaseValueObject) => of.isString() && !isNaN(Number(of.getValue()))
    const isAsked = isNumberText(valueObject)
    result.forEach((row, at) => {
      const cell = this.getValueOrDefault(at, column)
      if (cell && !cell.isError() && (isAsked || isNumberText(cell)))
        row[column] = cell.compare(valueObject, operator, isCaseSensitive)
    })
    // the cache leaves out the rows that are not equal, and ISERROR, IFERROR or a minus read a row
    // that is not there as #VALUE!, one without a value as FALSE
    for (let at = 0; at < this.getRowCount(); at++) result[at] ??= []
  }
  proto._batchOperatorValue = patched
  return {
    dispose() {
      if (proto._batchOperatorValue === patched) proto._batchOperatorValue = original
    },
  }
}
