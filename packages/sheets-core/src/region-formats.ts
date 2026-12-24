// SPDX-License-Identifier: Apache-2.0
// What Excel takes from the machine's regional settings, from the Region (docs/spec/editors/
// spreadsheet.md, Region formats): the app sets it from Settings › Region, the CLI from
// `--region`; en-US until then.
import * as numfmt from 'numfmt'
import { regionLocale } from '@gladoffice/platform/region'
import {
  DEFAULT_SHORT_DATE,
  shortDatePatternForSystemLocale,
} from '@gladoffice/xlsx-gateway/shared/short-date'
import { setSortLocale } from '@gladoffice/xlsx-gateway/glad/text-order'

export interface RegionFormats {
  /** numfmt's locale: separators and day and month names */
  readonly locale: string
  /** builtin formats 14 and 22 */
  readonly shortDate: string
  /** `[$-F800]` */
  readonly longDate: string
  /** `[$-F400]` */
  readonly time: string
  readonly decimal: string
  readonly group: string
}

const EN_US: RegionFormats = {
  locale: 'en-US',
  shortDate: DEFAULT_SHORT_DATE,
  longDate: 'dddd, mmmm d, yyyy',
  time: 'h:mm:ss AM/PM',
  decimal: '.',
  group: ',',
}

let current = EN_US

export const regionFormats = (): RegionFormats => current

/**
 * The Region a CSV file's fields are read by: its own, or with the decimal chosen by hand and
 * the other mark as its group (spreadsheet.md, CSV decimal separator); none for en-US's own.
 */
export function regionCsvFormats(decimal?: string): RegionFormats | undefined {
  if (decimal === undefined || decimal === current.decimal)
    return current.locale === 'en-US' ? undefined : current
  return { ...current, decimal, group: decimal === ',' ? '.' : ',' }
}

/** The decimal and group separator the engine reads a CSV file's fields by; none in en-US. */
export const regionCsvMarks = (decimal?: string): string | undefined => {
  const formats = regionCsvFormats(decimal)
  return formats && formats.decimal + formats.group
}

/** Formats and Sort's order for a two-letter region (its main language's), en-US for none. */
export function useRegionFormats(region: string | undefined): void {
  setSortLocale('en')
  if (!region || region === 'US') {
    current = EN_US
    return
  }
  let locale: string
  try {
    locale = regionLocale(region)
  } catch {
    current = EN_US
    return
  }
  setSortLocale(locale)
  // numfmt writes a locale it has no tables for in English
  if (!numfmt.getLocale(locale)) numfmt.addLocale(intlLocale(locale), locale)
  // the separators are Intl's, for numfmt too where its own differ (it knows `es-MX` only as
  // Spain, groups Austria with `.`; owner decision, 2026-12-09), so display and reading agree
  let [group = ',', decimal = '.'] = [
    ...numfmt.format('#,##0.0', 1000, { locale }).replace(/\d/g, ''),
  ]
  const parts = new Intl.NumberFormat(locale, { numberingSystem: 'latn' }).formatToParts(1234567.5)
  const intlDecimal = parts.find((part) => part.type === 'decimal')?.value
  const intlGroup = parts.find((part) => part.type === 'group')?.value ?? ''
  if (intlDecimal && (intlDecimal !== decimal || intlGroup !== group)) {
    decimal = intlDecimal
    group = intlGroup
    numfmt.addLocale({ ...numfmt.getLocale(locale), group, decimal }, locale)
  }
  current = {
    locale,
    shortDate: shortDatePatternForSystemLocale(locale),
    longDate: excelPattern(locale, { dateStyle: 'full' }) ?? EN_US.longDate,
    time: excelPattern(locale, { timeStyle: 'medium' }) ?? EN_US.time,
    decimal,
    group,
  }
}

/** numfmt's tables for a locale from Intl: separators, month and day names, AM/PM. */
function intlLocale(locale: string): Parameters<typeof numfmt.addLocale>[0] {
  const names = (
    options: Intl.DateTimeFormatOptions,
    count: number,
    date: (i: number) => number,
  ) => {
    const format = new Intl.DateTimeFormat(locale, {
      ...options,
      calendar: 'gregory',
      timeZone: 'UTC',
    })
    return Array.from({ length: count }, (_, i) => format.format(date(i)))
  }
  // 3 January 2016 was a Sunday
  const month = (i: number) => Date.UTC(2016, i, 9)
  const weekday = (i: number) => Date.UTC(2016, 0, 3 + i)
  const half = (hour: number) =>
    new Intl.DateTimeFormat(locale, { hour: 'numeric', hour12: true, timeZone: 'UTC' })
      .formatToParts(Date.UTC(2016, 0, 1, hour))
      .find((part) => part.type === 'dayPeriod')?.value
  const parts = new Intl.NumberFormat(locale, { numberingSystem: 'latn' }).formatToParts(1234567.5)
  const mark = (type: string) => parts.find((part) => part.type === type)?.value
  return {
    group: mark('group') ?? ',',
    decimal: mark('decimal') ?? '.',
    ampm: [half(3) ?? 'AM', half(15) ?? 'PM'],
    mmmm: names({ month: 'long' }, 12, month),
    mmm: names({ month: 'short' }, 12, month),
    dddd: names({ weekday: 'long' }, 7, weekday),
    ddd: names({ weekday: 'short' }, 7, weekday),
  }
}

/** Intl's pattern as an Excel format code; a sample with one-digit parts shows the padding. */
function excelPattern(locale: string, style: Intl.DateTimeFormatOptions): string | null {
  const parts = new Intl.DateTimeFormat(locale, {
    ...style,
    calendar: 'gregory',
    numberingSystem: 'latn',
    timeZone: 'UTC',
  }).formatToParts(new Date(Date.UTC(2016, 2, 9, 3, 4, 5)))
  const pad = (value: string, code: string) => (value.length > 1 ? code + code : code)
  let code = ''
  for (const { type, value } of parts) {
    if (type === 'weekday') code += 'dddd'
    else if (type === 'month') code += /^\d+$/.test(value) ? pad(value, 'm') : 'mmmm'
    else if (type === 'day') code += pad(value, 'd')
    else if (type === 'year') code += value.length === 2 ? 'yy' : 'yyyy'
    else if (type === 'hour') code += pad(value, 'h')
    else if (type === 'minute') code += 'mm'
    else if (type === 'second') code += 'ss'
    else if (type === 'dayPeriod') code += 'AM/PM'
    else if (type === 'literal' || type === 'era') {
      // newer ICU puts a narrow no-break space before AM/PM: a plain one in the code
      const text = value.replace(/\s/g, ' ')
      code += /^[\s,.:/-]*$/.test(text) ? text : `"${text}"`
    } else return null
  }
  return code
}
