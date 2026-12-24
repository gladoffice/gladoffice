// SPDX-License-Identifier: Apache-2.0
// Numbers and money as a Region writes them, read whole or not at all: the one reader of Sheets
// (docs/spec/editors/spreadsheet.md, Region formats, Typed values and CSV files) and of the
// chart tables (typed-number.ts). It imports nothing: Sheets loads it at first open.

/** a value as Excel keeps it: a number and the format the text implies */
export interface RegionValue {
  readonly v: number
  readonly z?: string
}

export interface RegionMarks {
  readonly locale: string
  readonly decimal: string
  readonly group: string
}

/** A region's main language with the region (`de-CH`); throws for a code that is none. */
export const regionLocale = (region: string): string =>
  `${new Intl.Locale(`und-${region}`).maximize().language}-${region}`

export function regionMarks(locale: string): RegionMarks {
  const parts = new Intl.NumberFormat(locale, { numberingSystem: 'latn' }).formatToParts(1234567.5)
  const mark = (type: string) => parts.find((part) => part.type === type)?.value
  return { locale, decimal: mark('decimal') ?? '.', group: mark('group') ?? '' }
}

// the regions that write their money in letters; every other sign is Unicode's (`€`, `US$`)
const LETTER_SIGNS: Record<string, string> = {
  CH: 'CHF',
  CZ: 'Kč',
  DK: 'kr\\.?',
  HU: 'Ft',
  ID: 'Rp',
  IS: 'kr',
  LI: 'CHF',
  MY: 'RM',
  NO: 'kr',
  PL: 'zł',
  RO: 'lei',
  SE: 'kr',
  ZA: 'R',
}

let rules: { marks: RegionMarks; number: RegExp; money: RegExp }

function numberRules(marks: RegionMarks) {
  if (rules?.marks !== marks) {
    const { group, decimal, locale } = marks
    // a space-like group separator takes any space; the Swiss one also the plain apostrophe
    const groups = /\s/.test(group) ? '   ' : /['’]/.test(group) ? "'’" : group
    const set = (chars: string) => `[${chars.replace(/[\\\]^-]/g, '\\$&')}]`
    const letters = LETTER_SIGNS[locale.slice(-2)]
    // India writes two digits between the marks before the last three (`1,23,456`)
    const latin = new Intl.NumberFormat(locale, { numberingSystem: 'latn' })
    const mark = set(groups)
    const pairs = /^\d\d\D/.test(latin.format(1234567))
      ? `|\\d{1,2}(?:${mark}\\d\\d)+${mark}\\d{3}`
      : ''
    const sign = `((?:[A-Z]{0,2}\\p{Sc}${letters ? `|${letters}` : ''})?)`
    rules = {
      marks,
      number: new RegExp(
        `^([+-]?)(\\d{1,3}(?:${mark}\\d{3})+${pairs}|\\d*)(?:${set(decimal)}(\\d*))?(?:[eE]([+-]?\\d+))?(\\s?%)?$`,
      ),
      money: new RegExp(`^(-?)\\s*${sign}(\\s*)(-?)(\\d.*?)(\\s*)${sign}$`, 'u'),
    }
  }
  return rules
}

export function readNumber(text: string, typed: boolean, marks: RegionMarks): RegionValue | null {
  const match = numberRules(marks).number.exec(text)
  if (!match) return null
  const [, sign, whole = '', fraction = '', exponent, percent] = match
  const digits = whole.replace(/\D/g, '')
  const plain = !fraction && exponent === undefined
  // codes (`007`) and identifiers past Excel's 15 digits stay text
  if (!/\d/.test(digits + fraction) || /^0\d/.test(digits) || (plain && digits.length > 15))
    return null
  const v = Number(`${sign}${digits || '0'}.${fraction || '0'}e${exponent ?? 0}`)
  // the engine reads a CSV field's groups of three only
  if (!typed && /\D\d\d\D/.test(whole)) return null
  // `+33 123 456` is a telephone number
  if (sign === '+' && (!typed || /\s/.test(whole))) return null
  if ((percent && !typed) || !Number.isFinite(v)) return null
  if (percent) return { v: v / 100, z: fraction ? '0.00%' : '0%' }
  if (exponent !== undefined) return { v, z: '0.00E+00' }
  if (digits.length < whole.length) return { v, z: fraction ? '#,##0.00' : '#,##0' }
  return { v }
}

/** Money, a negative in brackets: what only typing reads, in every region. */
export function readAmount(text: string, marks: RegionMarks): RegionValue | null {
  // an accounting format draws `$ (5.00)` and `-   5,00 €`
  const inner = /^([^\d(]*)\((.+)\)$/.exec(text)?.slice(1).join('')
  const match = numberRules(marks).money.exec(inner ?? text)
  if (!match) return null
  const [, minus, before, gap, innerMinus, digits = '', space, after] = match
  const sign = before || after
  const minuses = [minus, innerMinus, inner].filter(Boolean).length
  const read = readNumber(digits, true, marks)
  if (!read || (before && after) || (!sign && !inner && !/^-\s/.test(text)) || minuses > 1)
    return null
  let { z } = read
  if (sign) {
    if (z && !z.startsWith('#')) return null
    const shown = digits.includes(marks.decimal) ? '#,##0.00' : '#,##0'
    const label = sign === '$' ? sign : `"${sign}"`
    z = before ? label + (gap && ' ') + shown : shown + (space && ' ') + label
  }
  return {
    v: minuses ? 0 - read.v : read.v,
    ...(z && { z: inner === undefined ? z : `${z}_);(${z})` }),
  }
}
