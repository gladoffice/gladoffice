// SPDX-License-Identifier: Apache-2.0
// Typed values and CSV fields read as the Region writes them, whole or not at all
// (docs/spec/editors/spreadsheet.md, Region formats, Typed values and CSV files). The engine's
// CSV reader (`CsvRegion`,apps/sheets/native/xlsx-engine/src/glad/csv_import.rs) keeps the same
// rules. en-US's typed plain numbers and dates are left to the grid's own reader.
import { getLocale } from 'numfmt'
import { regionFormats, type RegionFormats } from '@gladoffice/sheets-core/region-formats'
import { readAmount, readNumber, type RegionValue } from '@gladoffice/platform/region-number'

export type { RegionValue }

const TIMED = /^(.+) (\d{1,2}):(\d{2})(?::(\d{2}))?(?:[ \u00a0\u202f](.+))?$/
const DATE = /^(\d{1,4})([./-]) ?(\d{1,2})(?:\2 ?(\d{1,4}))?(?:\.|[ \u00a0\u202f]?(\p{L}.*))?$/u
const MONTH_YEAR = /^(\d{1,2})\/(\d{4})$/
const HOURS = /^(\d{1,4}):([0-5]\d)(?::([0-5]\d))?$/
const DAY_MS = 86_400_000
const EPOCH = Date.UTC(1899, 11, 30)

/** Money, a negative in brackets, and times from `hoursFrom` on; typing leaves the grid the rest. */
function typedAmount(text: string, formats: RegionFormats, hoursFrom = 24): RegionValue | null {
  const [, hours = '', minutes = '', seconds] = HOURS.exec(text) ?? []
  if (hours && +hours >= hoursFrom)
    return {
      v: (+hours * 3600 + +minutes * 60 + +(seconds ?? 0)) / 86_400,
      z: `${+hours > 23 ? '[h]' : 'h'}:mm${seconds === undefined ? '' : ':ss'}`,
    }
  return readAmount(text, formats)
}

/** en-US's own marks: a CSV's dates stay text (spreadsheet.md, Typed values and CSV files). */
export const ownUs = ({ locale, decimal, asked }: RegionFormats): boolean =>
  locale === 'en-US' && decimal === '.' && !asked

/** A CSV field that is money, a number in brackets, a time or a percent. */
export function csvAmount(text: string, formats: RegionFormats): RegionValue | null {
  const percent = text.endsWith('%') && text[0] !== '+'
  const read = percent ? readNumber(text, true, formats) : typedAmount(text, formats, 0)
  if (!read?.z) return read
  // `(1.23456e5)` and `1e-5%` would be saved rounded once they moved
  if (/\de[+-]?\d/i.test(text)) return null
  // every decimal shows, so a moved cell is saved whole (`£1.859`)
  const at = text.indexOf(formats.decimal)
  const decimals = at < 0 ? 0 : text.slice(at + 1).search(/\D|$/)
  if (decimals < 3) return read
  return { v: read.v, z: read.z.replaceAll('.00', () => `.${'0'.repeat(decimals)}`) }
}

/**
 * The text as the Region (or `formats`, a CSV's decimal chosen by hand) reads it: a number or
 * a date; null for anything else, for en-US's own dates and for its typed plain numbers.
 * `typed` also reads a percent, a date without its year and `typedAmount`'s forms, as typing
 * in Excel does.
 */
export function regionValue(
  text: string,
  typed = false,
  formats = regionFormats(),
): RegionValue | null {
  const amount = typed ? typedAmount(text, formats) : null
  if (amount || (typed && ownUs(formats))) return amount
  const timed = typed ? TIMED.exec(text) : null
  if (timed) {
    const [, day = '', hours = '', minutes = '', seconds = '0', period] = timed
    const date = regionValue(day, false, formats)
    if (date?.z !== regionFormats().shortDate || +hours > 23 || +minutes > 59 || +seconds > 59)
      return null
    let hour = +hours
    if (period) {
      const [am, pm] = getLocale(formats.locale)!.ampm
      const word = period.toLowerCase()
      const afternoon = word === 'pm' || word === pm!.toLowerCase()
      if (hour < 1 || hour > 12 || (!afternoon && word !== 'am' && word !== am!.toLowerCase()))
        return null
      hour = (hour % 12) + (afternoon ? 12 : 0)
    }
    return { v: date.v + (hour * 3600 + +minutes * 60 + +seconds) / 86_400, z: `${date.z} hh:mm` }
  }
  const number = readNumber(text, typed, formats)
  if (number || ownUs(formats)) return number
  const order = formats.shortDate.replace(/[^dmy]/g, '')
  const dayFirst = order.indexOf('d') < order.indexOf('m')
  const yearFirst = order.startsWith('y')
  const monthYear = typed ? MONTH_YEAR.exec(text) : null
  const date = monthYear ?? DATE.exec(text)
  if (!date) return null
  const [, a = '', , b = '', c] = date
  const word = date[5]
  if (word && (!c || a.length === 4 || word !== formats.yearWord)) return null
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
