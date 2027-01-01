// SPDX-License-Identifier: Apache-2.0
// A loan paid back in equal payments at the end of each month, at a twelfth of the yearly rate a
// month. Nothing is rounded: a lender rounds each payment, so its total differs by some cents.
import {
  add,
  divide,
  exact,
  isNegative,
  isZero,
  multiply,
  raise,
  subtract,
  type Exact,
} from './exact'

export interface Loan {
  amount: Exact
  payment: Exact
  /** all payments together */
  total: Exact
  interest: Exact
}

/** 100 years */
export const MAX_MONTHS = 1200
const MAX_RATE = exact(1000)
const ONE = exact(1)

/** A term in whole months, `2.5` years too; null when it is none. */
export function termInMonths(term: Exact, unit: 'years' | 'months'): number | null {
  const { n, d } = unit === 'years' ? multiply(term, exact(12)) : term
  return n > 0n && n % d === 0n && n / d <= BigInt(MAX_MONTHS) ? Number(n / d) : null
}

/** What a loan of 1 costs a month; null for a rate or a term out of range. */
function monthlyShare(yearlyRate: Exact, months: number): Exact | null {
  if (!Number.isInteger(months) || months < 1 || months > MAX_MONTHS) return null
  if (isNegative(yearlyRate) || isNegative(subtract(MAX_RATE, yearlyRate))) return null
  if (isZero(yearlyRate)) return divide(ONE, exact(months))
  const rate = divide(yearlyRate, exact(1200))
  const grown = raise(add(ONE, rate), months)
  return divide(multiply(rate, grown), subtract(grown, ONE))
}

function loan(amount: Exact, payment: Exact, months: number): Loan {
  const total = multiply(payment, exact(months))
  return { amount, payment, total, interest: subtract(total, amount) }
}

/** The payments for an amount; `yearlyRate` in percent. */
export function loanFromAmount(amount: Exact, yearlyRate: Exact, months: number): Loan | null {
  const share = monthlyShare(yearlyRate, months)
  return share && !isNegative(amount) ? loan(amount, multiply(amount, share), months) : null
}

/** The other way: the amount that a monthly payment pays back. */
export function loanFromPayment(payment: Exact, yearlyRate: Exact, months: number): Loan | null {
  const share = monthlyShare(yearlyRate, months)
  return share && !isNegative(payment) ? loan(divide(payment, share), payment, months) : null
}
