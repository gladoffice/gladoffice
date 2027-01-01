// SPDX-License-Identifier: Apache-2.0
import { divide, exact, isNegative, isZero, multiply, negate, subtract, type Exact } from './exact'

const HUNDRED = exact(100)

/** `percent` % of `whole` */
export const percentOf = (percent: Exact, whole: Exact): Exact =>
  divide(multiply(percent, whole), HUNDRED)

/** What percentage of `whole` is `part`? Null when `whole` is zero. */
export const whatPercent = (part: Exact, whole: Exact): Exact | null =>
  isZero(whole) ? null : divide(multiply(part, HUNDRED), whole)

/**
 * The change from one value to another in percent of the first; null when that is zero. Of its
 * size, so that from −10 to −5 is a rise.
 */
export const percentChange = (from: Exact, to: Exact): Exact | null =>
  whatPercent(subtract(to, from), isNegative(from) ? negate(from) : from)

/** A price less `percent` %, and what that saves. */
export function priceLess(price: Exact, percent: Exact): { price: Exact; saved: Exact } {
  const saved = percentOf(percent, price)
  return { price: subtract(price, saved), saved }
}
