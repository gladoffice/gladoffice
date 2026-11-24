// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  functionDate,
  functionText,
  IFunctionService,
  NumberValueObject,
  StringValueObject,
  type BaseValueObject,
  type BaseFunction,
  type FUNCTION_NAMES_DATE,
} from '@univerjs/engine-formula'
import { isCalendarDatePattern } from './numfmt-fix'
import type { UniverRuntime } from './univer-state'

const [BuiltinText] = (functionText as [new (name: string) => BaseFunction, string][]).find(
  ([, name]) => name === 'TEXT',
)!

/// TEXT formats a calendar date in the workbook's epoch, as the grid shows it, and a
/// logical value as the text TRUE/FALSE so a text section applies (Univer returned the
/// logical value itself).
function textExecutor(is1904: () => boolean): BaseFunction {
  return new (class extends BuiltinText {
    override calculate(value: BaseValueObject, format: BaseValueObject): BaseValueObject {
      const pattern = `${format.getValue()}`
      // numfmt types elapsed seconds ([s].000) as a date; they keep the magnitude too.
      const shift =
        is1904() && !format.isArray() && isCalendarDatePattern(pattern) && !/\[s+\]/i.test(pattern)
      const convert = (v: BaseValueObject) =>
        v.isBoolean()
          ? StringValueObject.create(v.getValue() ? 'TRUE' : 'FALSE')
          : shift && v.isNumber()
            ? NumberValueObject.create(+v.getValue() + 1462)
            : v
      const input = value.isArray() ? value.map(convert) : convert(value)
      return super.calculate(input, format) as BaseValueObject
    }
  })('TEXT')
}

// Convert at the date-function boundary (and TEXT); arithmetic and stored serials keep their epoch.
export function installDateFunctions(
  runtime: UniverRuntime,
  is1904: () => boolean,
): { dispose(): void } {
  const service = runtime.univer.__getInjector().get(IFunctionService)
  const dates = functionDate as [
    new (name: FUNCTION_NAMES_DATE) => BaseFunction,
    FUNCTION_NAMES_DATE,
  ][]
  const originals = [...dates.map(([, name]) => name), 'TEXT']
    .map((name) => service.getExecutor(name))
    .filter((x) => x != null)
  const executors: BaseFunction[] = dates.map(
    ([Builtin, name]) =>
      new (class extends Builtin {
        override calculate(...args: BaseValueObject[]): BaseValueObject {
          const offset = is1904() ? 1462 : 0
          const inputs =
            /^(YEAR|MONTH|DAY|EDATE|EOMONTH|WEEKDAY|WEEKNUM|ISOWEEKNUM|WORKDAY(\.INTL)?)$/.test(
              name,
            )
              ? [0]
              : /^(DATEDIF|DAYS|DAYS360|NETWORKDAYS(\.INTL)?|YEARFRAC)$/.test(name)
                ? [0, 1]
                : []
          const normalized = args.map((value, index) => {
            const convert = (v: BaseValueObject) =>
              v.isNumber() && inputs.includes(index)
                ? NumberValueObject.create(
                    (name === 'YEARFRAC' ? Math.trunc(+v.getValue()) : +v.getValue()) + offset,
                  )
                : v
            return value.isArray() ? value.map(convert) : convert(value)
          })
          if (/^(WORKDAY|NETWORKDAYS)/.test(name)) {
            const holiday = name.endsWith('.INTL') ? 3 : 2
            if (normalized[holiday])
              normalized[holiday] = normalized[holiday].plus(NumberValueObject.create(offset))
          }
          const result = super.calculate(...normalized) as BaseValueObject
          if (result.isError()) return result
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
          return /^(DATE|DATEVALUE|EDATE|EOMONTH|TODAY|NOW|WORKDAY(\.INTL)?)$/.test(name)
            ? result.minus(NumberValueObject.create(offset))
            : result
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
