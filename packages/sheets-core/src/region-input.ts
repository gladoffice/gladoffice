// SPDX-License-Identifier: Apache-2.0
// Typed values and CSV fields read as the Region writes them, whole or not at all
// (docs/spec/editors/spreadsheet.md, Region formats, Typed values and CSV files). The engine's
// CSV reader (`CsvRegion`,apps/sheets/native/xlsx-engine/src/glad/csv_import.rs) keeps the same
// rules. en-US's plain numbers and dates are left to the grid's and the engine's own readers.
import { regionFormats, type RegionFormats } from '@gladoffice/sheets-core/region-formats'

/** a value as Excel keeps it: a number and the format the text implies */
export interface RegionValue {
  readonly v: number
  readonly z?: string
}

const TIMED = /^(\S+) (\d{1,2}):(\d{2})(?::(\d{2}))?$/
const DATE = /^(\d{1,4})([./-]) ?(\d{1,2})(?:\2 ?(\d{1,4}))?\.?$/
const MONTH_YEAR = /^(\d{1,2})\/(\d{4})$/
const LONG_HOURS = /^(\d{2,4}):([0-5]\d)(?::([0-5]\d))?$/
const DAY_MS = 86_400_000
const EPOCH = Date.UTC(1899, 11, 30)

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

let rules: {
  formats: RegionFormats
  number: RegExp
  money: RegExp
  dayFirst: boolean
  yearFirst: boolean
}

function regionRules(formats: RegionFormats) {
  if (rules?.formats !== formats) {
    const { group, decimal, shortDate, locale } = formats
    // a space-like group separator takes any space; the Swiss one also the plain apostrophe
    const groups = /\s/.test(group) ? '   ' : /['’]/.test(group) ? "'’" : group
    const set = (chars: string) => `[${chars.replace(/[\\\]^-]/g, '\\$&')}]`
    const order = shortDate.replace(/[^dmy]/g, '')
    const letters = LETTER_SIGNS[locale.slice(-2)]
    // India writes two digits between the marks before the last three (`1,23,456`)
    const latin = new Intl.NumberFormat(locale, { numberingSystem: 'latn' })
    const mark = set(groups)
    const pairs = /^\d\d\D/.test(latin.format(1234567))
      ? `|\\d{1,2}(?:${mark}\\d\\d)+${mark}\\d{3}`
      : ''
    const sign = `((?:[A-Z]{0,2}\\p{Sc}${letters ? `|${letters}` : ''})?)`
    rules = {
      formats,
      number: new RegExp(
        `^([+-]?)(\\d{1,3}(?:${mark}\\d{3})+${pairs}|\\d*)(?:${set(decimal)}(\\d*))?(?:[eE]([+-]?\\d+))?(\\s?%)?$`,
      ),
      money: new RegExp(`^(-?)\\s*${sign}(\\s*)(-?)(\\d.*?)(\\s*)${sign}$`, 'u'),
      dayFirst: order.indexOf('d') < order.indexOf('m'),
      yearFirst: order.startsWith('y'),
    }
  }
  return rules
}

function readNumber(text: string, typed: boolean, formats: RegionFormats): RegionValue | null {
  const match = regionRules(formats).number.exec(text)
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

/** What only typing reads, in every region: money, a negative in brackets, 24 hours and more. */
function typedAmount(text: string, formats: RegionFormats): RegionValue | null {
  const [, hours = '', minutes = '', seconds] = LONG_HOURS.exec(text) ?? []
  if (+hours > 23)
    return {
      v: (+hours * 3600 + +minutes * 60 + +(seconds ?? 0)) / 86_400,
      z: seconds === undefined ? '[h]:mm' : '[h]:mm:ss',
    }
  // an accounting format draws `$ (5.00)` and `-   5,00 €`
  const inner = /^([^\d(]*)\((.+)\)$/.exec(text)?.slice(1).join('')
  const match = regionRules(formats).money.exec(inner ?? text)
  if (!match) return null
  const [, minus, before, gap, innerMinus, digits = '', space, after] = match
  const sign = before || after
  const minuses = [minus, innerMinus, inner].filter(Boolean).length
  const read = readNumber(digits, true, formats)
  if (!read || (before && after) || (!sign && !inner && !/^-\s/.test(text)) || minuses > 1)
    return null
  let { z } = read
  if (sign) {
    if (z && !z.startsWith('#')) return null
    const shown = digits.includes(formats.decimal) ? '#,##0.00' : '#,##0'
    const label = sign === '$' ? sign : `"${sign}"`
    z = before ? label + (gap && ' ') + shown : shown + (space && ' ') + label
  }
  return {
    v: minuses ? 0 - read.v : read.v,
    ...(z && { z: inner === undefined ? z : `${z}_);(${z})` }),
  }
}

/**
 * The text as the Region (or `formats`, a CSV's decimal chosen by hand) reads it: a number or
 * a date; null for anything else and for en-US's own plain numbers and dates.
 * `typed` also reads a percent, a date without its year and `typedAmount`'s forms, as typing
 * in Excel does.
 */
export function regionValue(
  text: string,
  typed = false,
  formats = regionFormats(),
): RegionValue | null {
  const amount = typed ? typedAmount(text, formats) : null
  if (amount || (formats.locale === 'en-US' && formats.decimal === '.')) return amount
  const timed = typed ? TIMED.exec(text) : null
  if (timed) {
    const [, day = '', hours = '', minutes = '', seconds = '0'] = timed
    const date = regionValue(day, false, formats)
    if (date?.z !== regionFormats().shortDate || +hours > 23 || +minutes > 59 || +seconds > 59)
      return null
    return { v: date.v + (+hours * 3600 + +minutes * 60 + +seconds) / 86_400, z: `${date.z} hh:mm` }
  }
  const number = readNumber(text, typed, formats)
  if (number) return number
  const { dayFirst, yearFirst } = regionRules(formats)
  const monthYear = typed ? MONTH_YEAR.exec(text) : null
  const date = monthYear ?? DATE.exec(text)
  if (!date) return null
  const [, a = '', , b = '', c] = date
  let day: string, month: string, year: string | undefined
  // year first: the region's order where its short date starts so (`yyyy-dd-mm` in
  // Kyrgyzstan), else ISO's
  if (monthYear) [day, month, year] = ['1', a, date[2]]
  else if (a.length === 4)
    [year, month, day] = yearFirst && dayFirst ? [a, c ?? '', b] : [a, b, c ?? '']
  else if (a.length > 2 || (c === undefined ? !typed : yearFirst || c.length === 3)) return null
  else [day, month, year] = dayFirst ? [a, b, c] : [b, a, c]
  let y = year === undefined ? new Date().getFullYear() : Number(year)
  if (year?.length === 2) y += y < 30 ? 2000 : 1900
  const time = Date.UTC(y, Number(month) - 1, Number(day))
  const check = new Date(time)
  if (y < 1900 || check.getUTCDate() !== Number(day) || check.getUTCMonth() !== Number(month) - 1)
    return null
  const serial = (time - EPOCH) / DAY_MS
  // Excel counts 29 February 1900, which never was
  return {
    v: serial < 61 ? serial - 1 : serial,
    z: monthYear ? 'm/yyyy' : year === undefined ? 'd-mmm' : regionFormats().shortDate,
  }
}
