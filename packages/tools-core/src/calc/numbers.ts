// SPDX-License-Identifier: Apache-2.0
// Numbers as the interface language writes them (docs/spec/tools.md, Calculator).
import { asciiDigits } from '@gladoffice/platform/digits'
import { regionMarks } from '@gladoffice/platform/region-number'
import { negate, parseExact, toDecimal, toFixed, type Exact } from './exact'

type Changes = readonly [RegExp, string][]
const DIGIT_MARKS: Changes = [
  // direction marks come along when right-to-left text is copied
  [/[\u200e\u200f\u061c]/g, ''],
  [/．/g, '.'],
  [/，/g, ','],
  [/٬/g, ''],
]
const SIGNS: Changes = [
  [/[−–—－]/g, '-'],
  [/＋/g, '+'],
  [/[×✕∙·⋅＊xX]/g, '*'],
  [/[÷∶∕／:]/g, '/'],
  [/[％٪]/g, '%'],
  [/（/g, '('],
  [/）/g, ')'],
]
const changed = (text: string, changes: Changes): string =>
  changes.reduce((all, [from, to]) => all.replace(from, to), text)

/** Text whose numbers have plain digits and marks; `٫` stays, as it is a decimal mark in every language. */
export const plainDigits = (text: string): string => changed(asciiDigits(text), DIGIT_MARKS)

/** Typed or pasted text with plain digits and signs, and without spaces between thousands. */
export const plainText = (text: string): string =>
  changed(plainDigits(text), SIGNS)
    .replace(/(?<=\d)[\s'’](?=\d{3}(?!\d))/g, '')
    .trim()

export const decimalMark = (locale: string): string => regionMarks(locale).decimal

const GROUPED = /^\d{1,3}(?:[.,]\d{2,3})*[.,]\d{3}$/

/**
 * A number without its sign, of `plainText`. Point and comma are understood in every language,
 * since text is pasted from anywhere; only where one alone may be either (`1.234`), the language
 * decides.
 */
export function readDigits(text: string, locale: string): Exact | null {
  const [, body = '', exponent = ''] = /^([\d.,٫]*)(.*)$/.exec(text)!
  const marks = body.match(/[.,٫]/g) ?? []
  const last = marks.at(-1)
  if (!last) return parseExact(text)
  const mixed = new Set(marks).size > 1
  const thousands =
    !mixed &&
    (marks.length > 1 || (last === regionMarks(locale).group && /^[1-9]\d{0,2}.\d{3}$/.test(body)))
  const at = thousands ? body.length : body.lastIndexOf(last)
  const whole = body.slice(0, at)
  if ((thousands || mixed) && !GROUPED.test(whole)) return null
  if (mixed && whole.includes(last)) return null
  return parseExact(`${whole.replace(/[.,]/g, '')}.${body.slice(at + 1)}${exponent}`)
}

/** What a number field holds; a percent sign after it is allowed. Null when it is no number. */
export function readNumber(text: string, locale: string): Exact | null {
  const [, sign, digits = ''] = /^([+-]?)\s*(.*?)\s*%?$/.exec(plainText(text)) ?? []
  const value = readDigits(digits, locale)
  return value && sign === '-' ? negate(value) : value
}

/** The numbers of a typed text, read as one language writes them, in the form of another. */
export const numbersIn = (text: string, from: string, to: string): string =>
  plainDigits(text).replace(/[\d.,٫]*[.,٫][\d.,٫]*/g, (typed) => {
    const value = readDigits(typed, from)
    return value ? writeNumber(value, to, { digits: typed.length, grouped: false }) : typed
  })

export interface WriteOptions {
  /** how many digits before rounding (30) */
  digits?: number
  /** exactly so many decimals instead, as money has */
  places?: number
  /** thousands apart (true); false for text that is edited or copied */
  grouped?: boolean
}

/** A number as `locale` writes it: `1.234,5`. */
export function writeNumber(value: Exact, locale: string, options: WriteOptions = {}): string {
  const { digits, places, grouped = true } = options
  const text = places === undefined ? toDecimal(value, digits) : toFixed(value, places)
  const [, sign, whole = '', fraction, exponent = ''] = /^(-?)(\d+)(?:\.(\d+))?(e.*)?$/.exec(text)!
  // Intl keeps every digit of a bigint but not of a decimal, so the decimals are joined here
  const before = grouped
    ? new Intl.NumberFormat(locale, { numberingSystem: 'latn' }).format(BigInt(whole))
    : whole
  return sign + before + (fraction ? decimalMark(locale) + fraction : '') + exponent
}
