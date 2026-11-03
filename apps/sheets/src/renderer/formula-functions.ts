// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  functionDate,
  IFunctionService,
  NumberValueObject,
  type BaseValueObject,
  type BaseFunction,
  type FUNCTION_NAMES_DATE,
} from '@univerjs/engine-formula'
import type { UniverRuntime } from './univer-state'

/// Function-call extraction for file formulas. Pure text analysis: the
/// keep-cached-value decision needs to know WHICH functions a formula calls
/// so it can ask the running engine whether it implements every one of them.

/// Excel stores post-2007 functions behind `_xlfn.` (worksheet-scope
/// dynamic-array functions behind `_xlfn._xlws.`); the registry knows the
/// plain name. The sidecar already strips these on read, so this is only a
/// guard for formulas that reach the renderer through another path.
const STORAGE_MARKERS = /^(?:_XLFN\.|_XLWS\.)+/

function isIdentifierStart(character: string): boolean {
  return /[\p{L}_]/u.test(character)
}

function isIdentifierPart(character: string): boolean {
  return /[\p{L}\p{N}_.]/u.test(character)
}

function isBlank(character: string): boolean {
  return character === ' ' || character === '\t' || character === '\r' || character === '\n'
}

/// Skips a quoted run (`"..."` string literal or `'...'` sheet name) whose
/// opening quote sits at `index`; a doubled quote is an escaped quote.
/// Returns the index just past the closing quote (or the formula's end).
function skipQuoted(formula: string, index: number, quote: string): number {
  let cursor = index + 1
  while (cursor < formula.length) {
    if (formula[cursor] !== quote) {
      cursor += 1
      continue
    }
    if (formula[cursor + 1] === quote) {
      cursor += 2
      continue
    }
    return cursor + 1
  }
  return cursor
}

/// Skips a bracketed run (structured reference `Table[[#Headers],[Col]]` or
/// external-workbook index `[1]`) whose opening bracket sits at `index`.
/// Column names inside may contain "(" and would otherwise read as calls.
function skipBracketed(formula: string, index: number): number {
  let depth = 0
  let cursor = index
  while (cursor < formula.length) {
    const character = formula[cursor]
    if (character === '[') depth += 1
    else if (character === ']') {
      depth -= 1
      if (depth === 0) return cursor + 1
    }
    cursor += 1
  }
  return cursor
}

/// Canonical registry key for a called identifier: uppercase, storage
/// markers stripped (`_xlfn._xlws.FILTER` → `FILTER`).
export function canonicalFunctionName(identifier: string): string {
  return identifier.toUpperCase().replace(STORAGE_MARKERS, '')
}

/// Every function the formula calls, as canonical names, in first-seen
/// order. An identifier counts as a call only when the next non-blank
/// character is "(" — a reference or a defined name is never followed by
/// one, a call always is — so `Sheet1!A1` and `LOG10(A1)` sort themselves
/// out. Identifiers inside string literals, quoted sheet names, and
/// bracketed (structured / external) references are skipped.
export function extractFunctionNames(formula: string): string[] {
  const names = new Set<string>()
  const length = formula.length
  let index = 0
  while (index < length) {
    const character = formula[index] ?? ''
    if (character === '"' || character === "'") {
      index = skipQuoted(formula, index, character)
      continue
    }
    if (character === '[') {
      index = skipBracketed(formula, index)
      continue
    }
    if (!isIdentifierStart(character)) {
      index += 1
      continue
    }
    let end = index + 1
    while (end < length && isIdentifierPart(formula[end] ?? '')) end += 1
    // A letter glued to a number literal (1E5, 2.5E-3) is an exponent, not
    // an identifier; the digits before it were skipped one by one above.
    const previous = index === 0 ? '' : (formula[index - 1] ?? '')
    if (!/[\p{N}.]/u.test(previous)) {
      let after = end
      while (after < length && isBlank(formula[after] ?? '')) after += 1
      if (formula[after] === '(') names.add(canonicalFunctionName(formula.slice(index, end)))
    }
    index = end
  }
  return [...names]
}

// Convert at the date-function boundary; arithmetic and stored serials keep their epoch.
export function installDateFunctions(
  runtime: UniverRuntime,
  is1904: () => boolean,
): { dispose(): void } {
  const service = runtime.univer.__getInjector().get(IFunctionService)
  const dates = functionDate as [
    new (name: FUNCTION_NAMES_DATE) => BaseFunction,
    FUNCTION_NAMES_DATE,
  ][]
  const originals = dates.map(([, name]) => service.getExecutor(name)).filter((x) => x != null)
  const executors = dates.map(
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
