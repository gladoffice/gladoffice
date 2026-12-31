// SPDX-License-Identifier: Apache-2.0
// How a chart film writes its values (docs/spec/data-film.md, The film): by the locale of the
// Region, in a form that stays as wide while a value runs.

/** what a value's number format writes round it (sheets-core/film-table) */
export interface FilmUnit {
  prefix?: string
  suffix?: string
  percent?: boolean
  decimals?: number
}

/** a film with a value from here on writes three digits and a short unit (1.23M) */
const SHORT_FROM = 1e6

/** the decimals the values themselves have, at most two, more when all are small */
function decimalsOf(values: readonly number[]): number {
  const max = Math.max(...values.map(Math.abs))
  const limit = max > 0 && max < 0.1 ? Math.min(8, 1 - Math.floor(Math.log10(max))) : 2
  let most = 0
  for (const v of values)
    for (let d = most; d < limit; d++)
      if (Math.abs(v * 10 ** d - Math.round(v * 10 ** d)) > 1e-6 * Math.max(1, Math.abs(v)))
        most = d + 1
  return most
}

/** writes a value; `brief` leaves out zeros at the end (an axis) */
export type WriteValue = (v: number, brief?: boolean) => string

/** the writer of a film's values */
export function filmNumber(values: readonly number[], unit: FilmUnit, locale: string): WriteValue {
  const max = Math.max(0, ...values.map(Math.abs))
  const short = !unit.percent && max >= SHORT_FROM
  // large amounts read better whole
  const own = unit.decimals ?? (unit.percent ? 1 : max >= 1000 ? 0 : decimalsOf(values))
  const decimals = Math.min(8, own)
  const plain = (least: number) =>
    new Intl.NumberFormat(locale, {
      numberingSystem: 'latn',
      style: unit.percent ? 'percent' : 'decimal',
      minimumFractionDigits: least,
      maximumFractionDigits: short ? 0 : Math.max(least, decimals),
    })
  const compact = (least: number) =>
    new Intl.NumberFormat(locale, {
      numberingSystem: 'latn',
      notation: 'compact',
      minimumSignificantDigits: least,
      maximumSignificantDigits: 3,
    })
  const full = { plain: plain(short ? 0 : decimals), compact: compact(3) }
  const less = { plain: plain(0), compact: compact(1) }
  return (v, brief) => {
    const size = Math.abs(v)
    const text = (brief ? less : full)[short && size >= 1000 ? 'compact' : 'plain'].format(size)
    // −0.04 written with one decimal is no negative
    const sign = v < 0 && /[1-9]/.test(text) ? '−' : ''
    return `${sign}${unit.prefix ?? ''}${text}${unit.suffix ?? ''}`
  }
}
