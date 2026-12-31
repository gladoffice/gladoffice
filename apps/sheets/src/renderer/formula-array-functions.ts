// SPDX-License-Identifier: Apache-2.0
// SORT, SORTBY and UNIQUE as Excel orders and compares values (docs/spec/editors/spreadsheet.md,
// Held values): Univer compares a number with a text letter by letter, tells `a` from `A`, and
// takes the text "10" for the number.
import {
  functionLookup,
  functionMath,
  NumberValueObject,
  type ArrayValueObject,
  type BaseFunction,
  type BaseValueObject,
} from '@univerjs/engine-formula'
import { compareText } from '@gladoffice/xlsx-gateway/glad/text-order'
import { builtin } from './formula-functions'

type Cell = BaseValueObject | null | undefined

/** Numbers, texts, FALSE and TRUE, errors: what stands before what. */
const rankOf = (value: BaseValueObject): number =>
  value.isError() ? 3 : value.isBoolean() ? 2 : value.isString() ? 1 : 0

/** `order` is 1 or -1; empty cells are last in both. */
function compare(a: Cell, b: Cell, order: number): number {
  const [noA, noB] = [!a || a.isNull(), !b || b.isNull()]
  if (noA || noB) return Number(noA) - Number(noB)
  const rank = rankOf(a!)
  if (rank !== rankOf(b!)) return order * (rank - rankOf(b!))
  if (rank === 3) return 0
  const [left, right] = [a!.getValue(), b!.getValue()]
  return order * (rank === 1 ? compareText(String(left), String(right)) : +left - +right)
}

// the steps of Univer's functions that are replaced; its types keep them private
type Sorting = new (name: string) => BaseFunction & {
  _sort(column: number, order: number): (a: Cell[], b: Cell[]) => number
}
type SortingBy = new (name: string) => BaseFunction & {
  _compare(a: Cell, b: Cell, order: number): number
}
type Comparing = new (name: string) => BaseFunction & {
  _getRepeatRowsByObjects(cells: { r: number; valueObject: BaseValueObject }[]): number[][]
}

class Sort extends (builtin(functionLookup, 'SORT') as unknown as Sorting) {
  override calculate(from: BaseValueObject, ...how: BaseValueObject[]): BaseValueObject {
    // Univer sorts in place the rows it gets, which every other formula with the same range reads
    const copy = from.isArray() ? (from as ArrayValueObject).mapValue((value) => value) : from
    return super.calculate(copy, ...how) as BaseValueObject
  }
  override _sort(column: number, order: number) {
    return (a: Cell[], b: Cell[]) => compare(a[column], b[column], order)
  }
}

class SortBy extends (builtin(functionLookup, 'SORTBY') as unknown as SortingBy) {
  override _compare(a: Cell, b: Cell, order: number) {
    return compare(a, b, order)
  }
}

class Unique extends (builtin(functionLookup, 'UNIQUE') as unknown as Comparing) {
  override _getRepeatRowsByObjects(cells: { r: number; valueObject: BaseValueObject }[]) {
    const rows = new Map<string, number[]>()
    for (const { r, valueObject: value } of cells) {
      const key = value.isNull() ? '' : `${rankOf(value)}${String(value.getValue()).toLowerCase()}`
      const same = rows.get(key)
      if (same) same.push(r)
      else rows.set(key, [r])
    }
    return [...rows.values()].filter((same) => same.length > 1)
  }
}

/** SEQUENCE and RANDARRAY: Univer refuses an array larger than the grid from the formula's cell
 *  on, though a function around it takes it. A result with no room is `#SPILL!` all the same. */
function making(list: unknown, name: string): BaseFunction {
  const made = new (builtin(list, name))(name)
  const { setSheetRowColumnCount: set } = made
  made.setSheetRowColumnCount = function () {
    set.call(this, 1_048_576 + this.row, 16_384 + this.column)
  }
  return made
}

/** Excel takes the positions as lists too (`{1,3}`); Univer only one by one. */
function choosing(name: string): BaseFunction {
  const chosen = new (builtin(functionLookup, name))(name)
  const { calculate } = chosen
  chosen.calculate = function (from, ...positions) {
    const each = positions.flatMap((one) =>
      one.isArray() ? (one as ArrayValueObject).getArrayValue().flat() : [one],
    )
    return calculate.call(this, from, ...each.map((one) => one ?? NumberValueObject.create(0)))
  }
  return chosen
}

export const arrayFunctions = (): BaseFunction[] => [
  making(functionMath, 'SEQUENCE'),
  making(functionMath, 'RANDARRAY'),
  choosing('CHOOSECOLS'),
  choosing('CHOOSEROWS'),
  new Sort('SORT'),
  new SortBy('SORTBY'),
  new Unique('UNIQUE'),
]
