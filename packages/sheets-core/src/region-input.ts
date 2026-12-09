// SPDX-License-Identifier: Apache-2.0
// Typed values and CSV fields read as the Region writes them, whole or not at all
// (docs/spec/editors/spreadsheet.md, Region formats, Typed values and CSV files). The engine's
// CSV reader (`CsvRegion`,apps/sheets/native/xlsx-engine/src/csv_import.rs) keeps the same
// rules. en-US is left to the grid's and the engine's own readers.
import { regionFormats, type RegionFormats } from '@gladoffice/sheets-core/region-formats'

/** a value as Excel keeps it: a number and the format the text implies */
export interface RegionValue {
  readonly v: number
  readonly z?: string
}

const TIMED = /^(\S+) (\d{1,2}):(\d{2})(?::(\d{2}))?$/
const DATE = /^(\d{1,4})([./-]) ?(\d{1,2})(?:\2 ?(\d{1,4}))?\.?$/
const DAY_MS = 86_400_000
const EPOCH = Date.UTC(1899, 11, 30)

let rules: { formats: RegionFormats; number: RegExp; dayFirst: boolean; yearFirst: boolean }

function regionRules(formats: RegionFormats) {
  if (rules?.formats !== formats) {
    const { group, decimal, shortDate } = formats
    // a space-like group separator takes any space; the Swiss one also the plain apostrophe
    const groups = /\s/.test(group) ? '   ' : /['’]/.test(group) ? "'’" : group
    const set = (chars: string) => `[${chars.replace(/[\\\]^-]/g, '\\$&')}]`
    const order = shortDate.replace(/[^dmy]/g, '')
    rules = {
      formats,
      number: new RegExp(
        `^(-?)(\\d{1,3}(?:${set(groups)}\\d{3})+|\\d*)(?:${set(decimal)}(\\d*))?(?:[eE]([+-]?\\d+))?(%?)$`,
      ),
      dayFirst: order.indexOf('d') < order.indexOf('m'),
      yearFirst: order.startsWith('y'),
    }
  }
  return rules
}

/**
 * The text as the Region (or `formats`, a CSV's decimal chosen by hand) reads it: a number or
 * a date; null for anything else and for en-US's own marks.
 * `typed` also reads a percent and a date without its year, as typing in Excel does.
 */
export function regionValue(
  text: string,
  typed = false,
  formats = regionFormats(),
): RegionValue | null {
  if (formats.locale === 'en-US' && formats.decimal === '.') return null
  const timed = typed ? TIMED.exec(text) : null
  if (timed) {
    const [, day = '', hours = '', minutes = '', seconds = '0'] = timed
    const date = regionValue(day, false, formats)
    if (date?.z !== regionFormats().shortDate || +hours > 23 || +minutes > 59 || +seconds > 59)
      return null
    return { v: date.v + (+hours * 3600 + +minutes * 60 + +seconds) / 86_400, z: `${date.z} hh:mm` }
  }
  const { number, dayFirst, yearFirst } = regionRules(formats)
  const match = number.exec(text)
  if (match) {
    const [, sign, whole = '', fraction = '', exponent, percent] = match
    const digits = whole.replace(/\D/g, '')
    const plain = !fraction && exponent === undefined
    // codes (`007`) and identifiers past Excel's 15 digits stay text
    if (!/\d/.test(digits + fraction) || /^0\d/.test(digits) || (plain && digits.length > 15))
      return null
    const v = Number(`${sign}${digits || '0'}.${fraction || '0'}e${exponent ?? 0}`)
    if ((percent && !typed) || !Number.isFinite(v)) return null
    if (percent) return { v: v / 100, z: fraction ? '0.00%' : '0%' }
    if (exponent !== undefined) return { v, z: '0.00E+00' }
    if (digits.length < whole.length) return { v, z: fraction ? '#,##0.00' : '#,##0' }
    return { v }
  }
  const date = DATE.exec(text)
  if (!date) return null
  const [, a = '', , b = '', c] = date
  let day: string, month: string, year: string | undefined
  // year first: the region's order where its short date starts so (`yyyy-dd-mm` in
  // Kyrgyzstan), else ISO's
  if (a.length === 4) [year, month, day] = yearFirst && dayFirst ? [a, c ?? '', b] : [a, b, c ?? '']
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
    z: year === undefined ? 'd-mmm' : regionFormats().shortDate,
  }
}
