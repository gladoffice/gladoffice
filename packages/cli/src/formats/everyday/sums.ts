// SPDX-License-Identifier: Apache-2.0
// `everyday calc`, `percent`, `loan` and `units` (docs/spec/tools.md, Command line and MCP).
import {
  calculate,
  exact,
  loanFromAmount,
  loanFromPayment,
  percentChange,
  percentOf,
  priceLess,
  termInMonths,
  whatPercent,
  writeNumber,
  type CalculationError,
  type Exact,
} from '@gladoffice/tools-core/calc'
import {
  belowAbsoluteZero,
  convert,
  isUnit,
  kindOf,
  symbolOf,
  unitIds,
  unitsOf,
  type UnitId,
} from '@gladoffice/tools-core/units'
import type { CommandResult } from '../../result'
import { didYouMean } from '../../suggest'
import { has, needed, number, short, text, written, wrong, type Input } from './input'

const WHY: Record<CalculationError, string> = {
  empty: 'there is nothing to calculate',
  incomplete: 'the expression is not complete',
  divisionByZero: 'the expression divides by zero',
  unreadable: 'the expression cannot be read',
  tooLong: 'the expression is too long or its numbers are too large',
}

export function calc(input: Input): CommandResult {
  const expression = needed(input, 'expression')
  const locale = text(input, 'locale') ?? 'en'
  try {
    Intl.getCanonicalLocales(locale)
  } catch {
    throw wrong(`\`locale\` is no language: ${locale}`, 'give a language tag such as en or de-CH')
  }
  // a JSON number has a decimal point in every language
  const found =
    typeof input.expression === 'number'
      ? { ok: true as const, value: exact(expression) }
      : calculate(expression, locale)
  if (!found.ok)
    throw wrong(
      `${WHY[found.error]}: ${expression.slice(0, 200)}`,
      'use numbers and + - * / % ( ) only',
    )
  const value = writeNumber(found.value, locale)
  return {
    summary: `${expression} = ${value}`,
    detail: { ...written(found.value), written: value },
  }
}

const notZero = (value: Exact | null, field: string): Exact => {
  if (!value)
    throw wrong(`\`${field}\` is 0, which has no percentage`, undefined, undefined, 'out_of_range')
  return value
}

export function percent(input: Input): CommandResult {
  const given = ['percent', 'part', 'whole', 'from', 'to'].filter((field) => has(input, field))
  const answer = (value: Exact, summary: string, more: object = {}) => ({
    summary,
    detail: { ...written(value), ...more },
  })
  switch (given.join(' ')) {
    case 'percent whole': {
      const [share, whole] = [number(input, 'percent'), number(input, 'whole')]
      const part = percentOf(share, whole)
      const less = priceLess(whole, share).price
      return answer(
        part,
        `${short(share)}% of ${short(whole)} = ${short(part)}; ${short(whole)} less ${short(share)}% = ${short(less)}`,
        { less: written(less).result },
      )
    }
    case 'part whole': {
      const [part, whole] = [number(input, 'part'), number(input, 'whole')]
      const share = notZero(whatPercent(part, whole), 'whole')
      return answer(share, `${short(part)} is ${short(share)}% of ${short(whole)}`)
    }
    case 'from to': {
      const [from, to] = [number(input, 'from'), number(input, 'to')]
      const change = notZero(percentChange(from, to), 'from')
      return answer(change, `from ${short(from)} to ${short(to)}: ${short(change)}%`)
    }
    default:
      throw wrong(
        `percent takes two fields that belong together, this has ${given.join(', ') || 'none'}`,
        undefined,
        ['percent and whole', 'part and whole', 'from and to'],
      )
  }
}

/** the one of two fields that is given */
function oneOf(input: Input, a: string, b: string): string {
  if (has(input, a) === has(input, b))
    throw wrong(
      `loan takes either \`${a}\` or \`${b}\``,
      undefined,
      undefined,
      has(input, a) ? 'invalid_argument' : 'missing_argument',
    )
  return has(input, a) ? a : b
}

export function loan(input: Input): CommandResult {
  const known = oneOf(input, 'amount', 'payment')
  const unit = oneOf(input, 'years', 'months') as 'years' | 'months'
  const rate = number(input, 'rate')
  const months = termInMonths(number(input, unit), unit)
  const value = number(input, known)
  const found =
    months && (known === 'amount' ? loanFromAmount : loanFromPayment)(value, rate, months)
  if (!found)
    throw wrong(
      'no such loan: the term is 1 to 1200 whole months, the rate 0 to 1000 percent a year, and the money not below 0',
      undefined,
      undefined,
      'out_of_range',
    )
  const money = (sum: Exact) => writeNumber(sum, 'en', { places: 2, grouped: false })
  const { amount, payment, total, interest } = found
  return {
    summary: `${money(payment)} a month for ${months} months pays back ${money(amount)}; in all ${money(total)}, of it ${money(interest)} interest (a lender rounds each payment, so its total differs a little)`,
    detail: {
      amount: money(amount),
      payment: money(payment),
      total: money(total),
      interest: money(interest),
      months,
    },
  }
}

/** ids, symbols and the names English has for the units, one and many, here and in Britain */
let names: Map<string, UnitId> | undefined
function unitNames(): Map<string, UnitId> {
  if (names) return names
  names = new Map()
  for (const id of unitIds) {
    names.set(id, id).set(id.replaceAll('-', ' '), id)
    for (const locale of ['en', 'en-GB'])
      try {
        const format = new Intl.NumberFormat(locale, {
          style: 'unit',
          unit: id,
          unitDisplay: 'long',
        })
        for (const count of [1, 2]) names.set(format.format(count).replace(/^\d\s*/, ''), id)
      } catch {
        // Intl has no name for it (us-cup)
      }
  }
  return names
}

function unit(input: Input, field: 'from' | 'to'): UnitId | undefined {
  const typed = needed(input, field)
  return unitIds.find((id) => symbolOf(id) === typed) ?? unitNames().get(typed.toLowerCase())
}

const listed = (ids: readonly UnitId[]) => ids.map((id) => `${id} (${symbolOf(id)})`)

export function units(input: Input): CommandResult {
  const value = number(input, 'value')
  const [from, to] = [unit(input, 'from'), unit(input, 'to')]
  if (!from || !to) {
    const field = from ? 'to' : 'from'
    const other = from ?? to
    const typed = needed(input, field)
    const ids = other ? unitsOf(kindOf(other)) : unitIds
    const near = didYouMean(typed, ids)
    throw wrong(
      `\`${field}\` is no known unit: ${typed.slice(0, 60)}`,
      near && isUnit(near) ? `did you mean ${near}?` : 'use one of detail.supported',
      listed(ids),
    )
  }
  const result = convert(value, from, to)
  if (!result)
    throw wrong(
      `${from} is a unit of ${kindOf(from)}, ${to} one of ${kindOf(to)}`,
      `give \`to\` a unit of ${kindOf(from)}`,
      listed(unitsOf(kindOf(from))),
    )
  if (belowAbsoluteZero(value, from))
    throw wrong(
      `${short(value)} ${symbolOf(from)} is colder than anything can be (−273.15 °C)`,
      undefined,
      undefined,
      'out_of_range',
    )
  return {
    summary: `${short(value)} ${symbolOf(from)} = ${short(result)} ${symbolOf(to)}`,
    detail: { ...written(result), from, to },
  }
}
