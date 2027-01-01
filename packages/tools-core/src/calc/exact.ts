// SPDX-License-Identifier: Apache-2.0
// Exact numbers for the calculator and the units: a fraction of two whole numbers, so 0.1 + 0.2 is
// 0.3 and 1 ÷ 3 × 3 is 1. Only writing one as a decimal rounds.

/** `n / d`; `d` is above zero. Not in lowest terms: nothing here needs that. */
export interface Exact {
  readonly n: bigint
  readonly d: bigint
}

/** a power of ten past this is no number somebody means, and would only take time */
const MAX_POWER = 999

const tenTo = (power: number): bigint => 10n ** BigInt(power)
const size = (n: bigint): bigint => (n < 0n ? -n : n)

/** `12`, `-0.5`, `1.5e-9`; null for any other text. */
export function parseExact(text: string): Exact | null {
  const match = /^([+-]?)(?=\.?\d)(\d*)\.?(\d*)(?:e([+-]?\d{1,4}))?$/i.exec(text)
  if (!match) return null
  const [, sign, whole = '', fraction = '', exponent = '0'] = match
  if (Math.abs(Number(exponent)) > MAX_POWER) return null
  const digits = BigInt(whole + fraction) * (sign === '-' ? -1n : 1n)
  const power = Number(exponent) - fraction.length
  return power < 0 ? { n: digits, d: tenTo(-power) } : { n: digits * tenTo(power), d: 1n }
}

/** A number of our own code: `exact('0.3048')`. */
export function exact(text: string | number): Exact {
  const value = parseExact(String(text))
  if (!value) throw new Error(`not a number: ${text}`)
  return value
}

export const add = (a: Exact, b: Exact): Exact => ({ n: a.n * b.d + b.n * a.d, d: a.d * b.d })
export const negate = (a: Exact): Exact => ({ n: -a.n, d: a.d })
export const subtract = (a: Exact, b: Exact): Exact => add(a, negate(b))
export const multiply = (a: Exact, b: Exact): Exact => ({ n: a.n * b.n, d: a.d * b.d })
export const isZero = (a: Exact): boolean => a.n === 0n
export const isNegative = (a: Exact): boolean => a.n < 0n

/** `b` is not zero: the caller has asked. */
export function divide(a: Exact, b: Exact): Exact {
  const n = a.n * b.d
  const d = a.d * b.n
  return d < 0n ? { n: -n, d: -d } : { n, d }
}

/** `power` is a whole number from 0 up. */
export const raise = (a: Exact, power: number): Exact => ({
  n: a.n ** BigInt(power),
  d: a.d ** BigInt(power),
})

/** `n / d` to the nearest whole number, a half away from zero (both from 0 up) */
const nearest = (n: bigint, d: bigint): bigint => (2n * n + d) / (2n * d)

/** the whole number `digits` with its last `places` digits after a point */
function withPoint(digits: bigint, places: number): string {
  const text = String(digits).padStart(places + 1, '0')
  return places ? `${text.slice(0, -places)}.${text.slice(-places)}` : text
}

const withoutEndZeros = (text: string): string =>
  text.includes('.') ? text.replace(/\.?0+$/, '') : text

/** With exactly `places` decimals, as money is written: `1013.40`. */
export function toFixed(value: Exact, places: number): string {
  const digits = nearest(size(value.n) * tenTo(places), value.d)
  return (value.n < 0n && digits > 0n ? '-' : '') + withPoint(digits, places)
}

/**
 * To `digits` digits, without zeros at the end: `0.3`, `1.5e-12`. Whole digits are never rounded
 * away below 1e30; from there on, and below 1e-9, a power of ten is written.
 */
export function toDecimal(value: Exact, digits = 30): string {
  const n = size(value.n)
  const { d } = value
  if (n === 0n) return '0'

  // the power of ten of the first digit, from the lengths, which are at most one off
  let power = String(n).length - String(d).length
  if (power < 0 ? n * tenTo(-power) < d : n < d * tenTo(power)) power--

  const places = digits - 1 - power
  if (power >= -9 && power < 30) return withoutEndZeros(toFixed(value, Math.max(0, places)))

  let first = places < 0 ? nearest(n, d * tenTo(-places)) : nearest(n * tenTo(places), d)
  // 9.99… rounded up to 10
  if (String(first).length > digits) {
    first /= 10n
    power++
  }
  const sign = value.n < 0n ? '-' : ''
  return `${sign}${withoutEndZeros(withPoint(first, digits - 1))}e${power}`
}
