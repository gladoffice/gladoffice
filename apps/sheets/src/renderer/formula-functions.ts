// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { getNumfmtParseValueFilter, isRealNum } from '@univerjs/core'
import {
  ArrayValueObject,
  ErrorType,
  NullValueObject,
  ErrorValueObject,
  functionDate,
  functionFinancial,
  functionText,
  IFunctionService,
  NumberValueObject,
  StringValueObject,
  type BaseReferenceObject,
  type BaseValueObject,
  type BaseFunction,
} from '@univerjs/engine-formula'
import { textFunction } from '@gladoffice/sheets-core/display-text'
import { halfWidthMarks, wordDate } from '@gladoffice/sheets-core/region-input'
import type { UniverRuntime } from './univer-state'

/** A function class of Univer's own. */
type Builtin = new (name: string) => BaseFunction

/** Univer's own class of a function, from one of its `function*` lists. */
export const builtin = (list: unknown, name: string): Builtin =>
  (list as [Builtin, string][]).find(([, builtinName]) => builtinName === name)![0]

const BuiltinText = builtin(functionText, 'TEXT')
const BuiltinIsoWeekNum = builtin(functionDate, 'ISOWEEKNUM')

/**
 * Applies `each` to the arguments element by element, broadcasting a single row, column or value
 * against arrays as Excel does; a 1x1 result is the value itself.
 */
export function elementwise(
  args: readonly BaseValueObject[],
  each: (...values: BaseValueObject[]) => BaseValueObject,
): BaseValueObject {
  const arrays = args.filter((arg) => arg.isArray()) as ArrayValueObject[]
  if (arrays.length === 0) return each(...args)
  const rows = Math.max(...arrays.map((arg) => arg.getRowCount()))
  const columns = Math.max(...arrays.map((arg) => arg.getColumnCount()))
  const at = (arg: BaseValueObject, row: number, column: number): BaseValueObject => {
    if (!arg.isArray()) return arg
    const array = arg as ArrayValueObject
    const r = array.getRowCount() === 1 ? 0 : row
    const c = array.getColumnCount() === 1 ? 0 : column
    return (
      (r < array.getRowCount() && c < array.getColumnCount() ? array.get(r, c) : null) ??
      ErrorValueObject.create(ErrorType.NA)
    )
  }
  const values = Array.from({ length: rows }, (_, row) =>
    Array.from({ length: columns }, (_, column) =>
      each(...args.map((arg) => at(arg, row, column))),
    ),
  )
  if (rows === 1 && columns === 1) return values[0]![0]!
  return arrayOf(values)
}

/** An array result of rows of values. */
export function arrayOf(rows: BaseValueObject[][]): ArrayValueObject {
  return ArrayValueObject.create({
    calculateValueList: rows,
    rowCount: rows.length,
    columnCount: rows[0]?.length ?? 0,
    unitId: '',
    sheetId: '',
    row: -1,
    column: -1,
  } as unknown as Parameters<typeof ArrayValueObject.create>[0])
}

/** The first value of an argument: a reference's top-left cell, an array's first element. */
export function firstValue(value: BaseValueObject): BaseValueObject {
  const top = value.isReferenceObject?.()
    ? (value as unknown as BaseReferenceObject).toArrayValueObject().get(0, 0)
    : value.isArray()
      ? (value as ArrayValueObject).get(0, 0)
      : value
  return top ?? NullValueObject.create()
}

/** DATEVALUE and VALUE of a text as typing reads it: `read` is Univer's own, for half-width text. */
export function typedText(
  text: BaseValueObject,
  read: (text: BaseValueObject) => BaseValueObject,
): BaseValueObject {
  return elementwise([text], (one) => {
    if (!one.isString()) return read(one)
    const half = halfWidthMarks(String(one.getValue()))
    const date = wordDate(half)
    return date ? NumberValueObject.create(date.v) : read(StringValueObject.create(half))
  })
}

/// TEXT formats with the grid's own formatter (sheets-core's number-format: Excel's corrections
/// to numfmt, the workbook's date system), with spaces where the grid lays out padding. A logical
/// value is formatted as the text TRUE/FALSE, so a text section applies.
function textExecutor(is1904: () => boolean): BaseFunction {
  return new (class extends BuiltinText {
    override calculate(value: BaseValueObject, format: BaseValueObject): BaseValueObject {
      if (value.isError()) return value
      if (format.isError()) return format
      return elementwise([value, format], (text, pattern) => {
        if (text.isError()) return text
        if (pattern.isError()) return pattern
        if (pattern.isBoolean()) return ErrorValueObject.create(ErrorType.VALUE)
        const code = pattern.isNull() ? '' : `${pattern.getValue()}`
        let input: number | string
        if (text.isBoolean()) input = text.getValue() ? 'TRUE' : 'FALSE'
        else if (text.isNull()) input = 0
        else if (text.isNumber()) input = +text.getValue()
        else {
          const raw = `${text.getValue()}`
          const parsed = isRealNum(raw) ? null : getNumfmtParseValueFilter(raw)
          input = isRealNum(raw) ? Number(raw) : typeof parsed?.v === 'number' ? parsed.v : raw
        }
        const shown = textFunction(input, code, is1904())
        return shown === null
          ? ErrorValueObject.create(ErrorType.VALUE)
          : StringValueObject.create(shown)
      })
    }
  })('TEXT')
}

/// The ISO 8601 week of a 1900-system serial: the week (Monday to Sunday) whose Thursday falls in
/// the year, week 1 holding 4 January.
function isoWeek(serial: number): number {
  const day = Math.floor(serial)
  // Excel's weekdays run on the serial: with its 29 February 1900, which never was, serial 1
  // (its 1 January 1900) is a Sunday, so earlier dates count from the same epoch
  const date = new Date(Date.UTC(1899, 11, 30) + day * 86_400_000)
  const thursday = new Date(date)
  thursday.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7) + 3)
  const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1)
  return Math.floor((thursday.getTime() - yearStart) / 86_400_000 / 7) + 1
}

/// ISOWEEKNUM, and WEEKNUM with return type 21, is the ISO week (Univer's ran past 53 in the first
/// days of a year); a text date goes through Univer's own parsing.
function isoWeekOf(serial: BaseValueObject, fallback: BaseFunction): BaseValueObject {
  return elementwise([serial], (value) => {
    if (value.isError()) return value
    if (!value.isNumber() && !value.isNull()) return fallback.calculate(value) as BaseValueObject
    const number = value.isNull() ? 0 : +value.getValue()
    if (number < 0) return ErrorValueObject.create(ErrorType.NUM)
    return NumberValueObject.create(isoWeek(number))
  })
}

export const isSingleCell = (value: BaseValueObject): boolean =>
  (value as ArrayValueObject).getRowCount() === 1 &&
  (value as ArrayValueObject).getColumnCount() === 1

const bonds = /^(COUP(DAYBS|DAYS|DAYSNC|NCD|PCD|NUM)|PRICE|YIELD|M?DURATION|ACCRINT)$/
const monthEnd = new (builtin(functionDate, 'EOMONTH'))('EOMONTH')
const days360 = new (builtin(functionDate, 'DAYS360'))('DAYS360')
const count = new (builtin(functionFinancial, 'COUPNUM'))('COUPNUM')

// Univer's private coupon helpers move Feb 29 to the settlement year, which can turn it into March 1.
// COUPNUM walks back from maturity itself, so its count still indexes the right month ends.
function monthEndBond(name: string, args: BaseValueObject[], result: BaseValueObject) {
  const [start, end] = args
  if (name === 'COUPNUM' || !start?.isNumber() || !end?.isNumber()) return result
  const num = NumberValueObject.create
  const read = (fn: BaseFunction, ...values: BaseValueObject[]) =>
    +(fn.calculate(...values) as BaseValueObject).getValue()
  const at = (months: number) => read(monthEnd, end, num(months))
  if (+start.getValue() >= +end.getValue() || at(0) !== +end.getValue()) return result
  const index = name.startsWith('COUP') ? 2 : name.endsWith('DURATION') ? 4 : 5
  const s = Math.trunc(+start.getValue())
  const frequency = Math.trunc(+args[index]!.getValue())
  const basis = Math.trunc(+(args[index + 1]?.getValue() ?? 0))
  const n = read(count, start, end, args[index]!)
  const step = 12 / frequency
  const fixed = basis === 0 || basis === 4
  const days = (a: number, b: number) =>
    fixed ? read(days360, num(a), num(b), num(+(basis === 4))) : b - a
  const length = (a: number, b: number) =>
    basis === 1 ? b - a : (basis === 3 ? 365 : 360) / frequency
  let prev = at(-n * step)
  let next = at((1 - n) * step)
  if (name === 'ACCRINT') {
    const settlement = +args[2]!.getValue()
    let left = settlement > +end.getValue() && args[7] && !args[7].getValue() ? +end.getValue() : s
    let periods = 0
    for (let i = 1 - n; left < settlement; i++) {
      next = at(i * step)
      if (next > left) periods += days(left, Math.min(next, settlement)) / length(prev, next)
      prev = next
      left = Math.max(left, next)
    }
    const principal = args[4]!.isNull() ? 1000 : +args[4]!.getValue()
    return num((periods * +args[3]!.getValue() * principal) / frequency)
  }
  const elapsed = days(prev, s)
  const period = length(prev, next)
  const remaining = fixed ? period - elapsed : next - s
  if (name === 'COUPPCD') return num(prev)
  if (name === 'COUPNCD') return num(next)
  if (name === 'COUPDAYBS') return num(elapsed)
  if (name === 'COUPDAYS') return num(period)
  if (name === 'COUPDAYSNC') return num(remaining)
  const coupon = (100 * +args[2]!.getValue()) / frequency
  const value = +args[3]!.getValue()
  const par = index === 4 ? 100 : +args[4]!.getValue()
  const accrued = (coupon * elapsed) / period
  if (n === 1 && (name === 'PRICE' || name === 'YIELD')) {
    const time = (1 - elapsed / period) / frequency
    if (name === 'PRICE') return num((par + coupon) / (1 + time * value) - accrued)
    return num((par + coupon - value - accrued) / (value + accrued) / time)
  }
  let y = name === 'YIELD' ? 0 : value
  for (let attempt = 0; attempt < 100; attempt++) {
    const base = 1 + y / frequency
    let price = 0,
      weighted = 0
    for (let i = 0; i < n; i++) {
      const t = i + remaining / period
      const payment = coupon + (i === n - 1 ? par : 0)
      const pv = payment / base ** t
      price += pv
      weighted += (pv * t) / frequency
    }
    if (name === 'PRICE') return num(price - accrued)
    if (name === 'DURATION') return num(weighted / price)
    if (name === 'MDURATION') return num(weighted / price / base)
    const error = price - accrued - value
    if (Math.abs(error) < value * 1e-12) return num(y)
    y += (error * base) / weighted
    if (y <= -frequency) break
  }
  return ErrorValueObject.create(ErrorType.NUM)
}

// Convert at the date-function boundary (and TEXT); arithmetic and stored serials keep their epoch.
export function installDateFunctions(
  runtime: UniverRuntime,
  is1904: () => boolean,
): { dispose(): void } {
  const service = runtime.univer.__getInjector().get(IFunctionService)
  const iso = new BuiltinIsoWeekNum('ISOWEEKNUM')
  const dates = [
    ...functionDate,
    ...(functionFinancial as [Builtin, string][]).filter(([, name]) => bonds.test(name)),
  ] as [Builtin, string][]
  const originals = [...dates.map(([, name]) => name), 'TEXT']
    .map((name) => service.getExecutor(name))
    .filter((x) => x != null)
  const executors: BaseFunction[] = dates.map(
    ([Builtin, name]) =>
      new (class extends Builtin {
        override calculate(...args: BaseValueObject[]): BaseValueObject {
          const offset = is1904() ? 1462 : 0
          let inputs =
            /^(YEAR|MONTH|DAY|EDATE|EOMONTH|WEEKDAY|WEEKNUM|ISOWEEKNUM|WORKDAY(\.INTL)?)$/.test(
              name,
            )
              ? [0]
              : /^(DATEDIF|DAYS|DAYS360|NETWORKDAYS(\.INTL)?|YEARFRAC)$/.test(name)
                ? [0, 1]
                : []
          if (bonds.test(name)) inputs = name === 'ACCRINT' ? [0, 1, 2] : [0, 1]
          const normalized = args.map((value, index) => {
            const convert = (v: BaseValueObject) =>
              v.isNumber() && inputs.includes(index)
                ? NumberValueObject.create(
                    (name === 'YEARFRAC' ? Math.trunc(+v.getValue()) : +v.getValue()) + offset,
                  )
                : v
            return value.isArray() ? value.map(convert) : convert(value)
          })
          // Univer's WORKDAY.INTL checks a one-cell start date and day count but reads the
          // references themselves
          if (name === 'WORKDAY.INTL')
            for (const index of [0, 1]) {
              const arg = normalized[index]
              if (arg?.isArray() && isSingleCell(arg))
                normalized[index] = (arg as ArrayValueObject).get(0, 0) ?? NullValueObject.create()
            }
          if (/^(WORKDAY|NETWORKDAYS)/.test(name)) {
            const holiday = name.endsWith('.INTL') ? 3 : 2
            if (holiday === 3 && normalized[2]?.isNull())
              normalized[2] = NumberValueObject.create(1)
            if (normalized[holiday])
              normalized[holiday] = normalized[holiday].plus(NumberValueObject.create(offset))
          }
          const kind = normalized[1]?.isArray()
            ? (normalized[1] as ArrayValueObject).get(0, 0)
            : normalized[1]
          const result = (
            name === 'ISOWEEKNUM' ||
            (name === 'WEEKNUM' && kind?.isNumber() && Math.floor(+kind.getValue()) === 21)
              ? isoWeekOf(normalized[0]!, iso)
              : name === 'DATEVALUE'
                ? typedText(normalized[0]!, (one) => super.calculate(one) as BaseValueObject)
                : super.calculate(...normalized)
          ) as BaseValueObject
          if (result.isError()) return result
          if (!offset && name === 'DAY')
            return elementwise([normalized[0]!, result], (serial, day) =>
              serial.isNumber() && Math.floor(+serial.getValue()) === 60
                ? NumberValueObject.create(29)
                : day,
            )
          if (!offset && name === 'DATE')
            return elementwise([...normalized, result], (year, month, day, serial) => {
              if (!serial.isNumber() || +serial.getValue() !== 61) return serial
              const y = Math.trunc(+year.getValue())
              const m = Math.trunc(+month.getValue())
              const d = Math.trunc(+day.getValue())
              return (y === 1900 || y === 0) && ((m === 2 && d === 29) || (m === 1 && d === 60))
                ? NumberValueObject.create(60)
                : serial
            })
          // Univer lets a day the month does not have run into the next one
          if (name === 'EDATE')
            return elementwise([normalized[0]!, normalized[1]!, result], (start, months, date) => {
              if (!date.isNumber()) return date
              const end = +(monthEnd.calculate(start, months) as BaseValueObject).getValue()
              const last = Math.min(+date.getValue(), end) - offset
              return NumberValueObject.create(last, date.getPattern())
            })
          if (
            name === 'YEARFRAC' &&
            normalized.slice(0, 2).every((v) => v.isNumber()) &&
            Math.trunc(+(args[2]?.getValue() ?? 0)) === 1
          ) {
            const [a, b] = normalized
              .slice(0, 2)
              .map((v) => +v.getValue())
              .sort((a, b) => a - b)
            return NumberValueObject.create(actualActual(a!, b!))
          }
          const answer = bonds.test(name)
            ? monthEndBond(name, normalized.map(firstValue), result)
            : result
          return /^(COUPNCD|COUPPCD|DATE|DATEVALUE|EOMONTH|TODAY|NOW|WORKDAY(\.INTL)?)$/.test(name)
            ? answer.minus(NumberValueObject.create(offset))
            : answer
        }
      })(name),
  )
  executors.push(textExecutor(is1904))
  service.registerExecutors(...executors)
  const timer = setTimeout(() => service.registerExecutors(...executors), 0)
  return {
    dispose() {
      clearTimeout(timer)
      service.registerExecutors(...originals)
    },
  }
}

function actualActual(start: number, end: number): number {
  const date = (serial: number) =>
    new Date(Date.UTC(1899, 11, 30) + (serial + (serial < 60 ? 1 : 0)) * 86400000)
  const a = date(start),
    b = date(end),
    first = a.getUTCFullYear(),
    last = b.getUTCFullYear()
  const leap = (year: number) => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  let denominator = 365
  if (end > start && b > new Date(Date.UTC(first + 1, a.getUTCMonth(), a.getUTCDate()))) {
    denominator = (Date.UTC(last + 1, 0, 1) - Date.UTC(first, 0, 1)) / 86400000 / (last - first + 1)
  } else if (
    first === last
      ? leap(first)
      : (leap(first) && a <= new Date(Date.UTC(first, 1, 29))) ||
        (leap(last) && b >= new Date(Date.UTC(last, 1, 29)))
  )
    denominator = 366
  return (end - start) / denominator
}
