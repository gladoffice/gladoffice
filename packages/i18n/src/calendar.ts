// SPDX-License-Identifier: Apache-2.0
// Dates in the interface language (@gladoffice/i18n/calendar): the week's first day, the
// weekday names, a month's grid, and a date written and read in the language's order
// (docs/spec/shell.md, Dates are a shared field; the Calendar viewer's month view). An ISO
// date is `YYYY-MM-DD`, a calendar day: the ISO helpers count in UTC, so no time zone's
// skipped or doubled day and no year below 100 (which `new Date(y, …)` reads as 19yy) moves it.

/** The language's first day of the week: 1 Monday … 7 Sunday (Intl week info; Monday if unknown). */
export function firstWeekday(lang: string): number {
  try {
    const locale = new Intl.Locale(lang) as Intl.Locale & {
      weekInfo?: { firstDay: number }
      getWeekInfo?: () => { firstDay: number }
    }
    return (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 1
  } catch {
    return 1
  }
}

/** The seven short weekday names, starting on `first` (1 Monday … 7 Sunday). */
export function weekdayNames(lang: string, first: number = firstWeekday(lang)): string[] {
  const format = new Intl.DateTimeFormat(lang, { weekday: 'short', timeZone: 'UTC' })
  // 2023-01-01 was a Sunday
  return Array.from({ length: 7 }, (_, i) =>
    format.format(Date.UTC(2023, 0, 1 + ((first + i) % 7))),
  )
}

/** A UTC day; any year, also below 100. */
function utc(year: number, month: number, day: number): Date {
  const date = new Date(0)
  date.setUTCFullYear(year, month, day)
  return date
}

/** The month's name and year, as the language writes them ("December 2026"). */
export function monthTitle(lang: string, year: number, month: number): string {
  return new Intl.DateTimeFormat(lang, {
    month: 'long',
    year: 'numeric',
    calendar: 'gregory',
    timeZone: 'UTC',
  }).format(utc(year, month, 1))
}

/** The days of a month's grid: whole weeks from `first` (1 Monday … 7 Sunday), local dates. */
export function monthDays(year: number, month: number, first: number): Date[] {
  const start = new Date(year, month, 1)
  const offset = (start.getDay() - (first % 7) + 7) % 7
  const length = new Date(year, month + 1, 0).getDate()
  const weeks = Math.ceil((offset + length) / 7)
  return Array.from({ length: weeks * 7 }, (_, i) => new Date(year, month, 1 - offset + i))
}

/** The ISO days of a month's grid: whole weeks from `first` (1 Monday … 7 Sunday). */
export function gridDays(year: number, month: number, first: number): string[] {
  const offset = (utc(year, month, 1).getUTCDay() - (first % 7) + 7) % 7
  const length = utc(year, month + 1, 0).getUTCDate()
  const weeks = Math.ceil((offset + length) / 7)
  return Array.from({ length: weeks * 7 }, (_, i) => utcIso(utc(year, month, 1 - offset + i)))
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0')

/** A local date (today, a clock time) as an ISO date. */
export const isoDate = (date: Date): string =>
  `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

const utcIso = (date: Date): string =>
  `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`

/** An ISO date's year, month (1–12) and day, or null when it is not a real day. */
export function isoParts(iso: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!m) return null
  return realDay(+m[1]!, +m[2]!, +m[3]!) ? { year: +m[1]!, month: +m[2]!, day: +m[3]! } : null
}

/** The weekday of an ISO date: 0 Sunday … 6 Saturday. */
export const isoWeekday = (iso: string): number => fromIso(iso).getUTCDay()

/** a real day from year 1 to 9999, as a UTC date */
function realDay(year: number, month: number, day: number): Date | null {
  if (year < 1 || year > 9999) return null
  const date = utc(year, month - 1, day)
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
    ? date
    : null
}

const fromIso = (iso: string): Date => {
  const { year, month, day } = isoParts(iso)!
  return utc(year, month - 1, day)
}

// the Gregorian calendar, as the ISO value (Thai would otherwise count Buddhist years)
const numeric = (lang: string) =>
  new Intl.DateTimeFormat(lang, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    calendar: 'gregory',
    timeZone: 'UTC',
  })

/**
 * An ISO date written in the language's numeric order ("12/05/2026", "05.12.2026"); '' when
 * not a day. The year has four digits, so a year before 1000 reads back as itself.
 */
export function formatDate(iso: string, lang: string): string {
  const parts = isoParts(iso)
  if (!parts) return ''
  const format = numeric(lang)
  return format
    .formatToParts(utc(parts.year, parts.month - 1, parts.day))
    .map((part) =>
      // in any script's digits (Arabic-Indic too)
      part.type === 'year' && /^\p{Nd}{1,3}$/u.test(part.value)
        ? new Intl.NumberFormat(lang, { minimumIntegerDigits: 4, useGrouping: false }).format(
            parts.year,
          )
        : part.value,
    )
    .join('')
}

/**
 * A typed date read in the language's order (day, month and year as numbers, any separators,
 * or digits only: two for the day and the month, the rest the year), or as an ISO date; the
 * ISO date, or null when it is not a real day. A year of one or two digits is this century's;
 * of three or four digits, itself; longer is no date.
 */
export function parseDate(text: string, lang: string): string | null {
  const trimmed = text.trim()
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number) as [number, number, number]
    const date = realDay(y, m, d)
    return date ? utcIso(date) : null
  }
  // digits in another script (Arabic-Indic, Devanagari, Thai…) read as their values
  const digits = trimmed.replace(/\p{Nd}/gu, digitValue)
  const order = numeric(lang)
    .formatToParts(utc(2026, 11, 5))
    .map((part) => part.type)
    .filter((type) => type === 'year' || type === 'month' || type === 'day')
  if (order.length !== 3) return null
  let numbers = digits.match(/\d+/g)
  // digits only (a phone's number keyboard): ddmmyyyy, mmddyy, yyyymmdd… in the language's order
  if (
    numbers?.length === 1 &&
    /^\d+$/.test(digits) &&
    (digits.length === 6 || digits.length === 8)
  ) {
    const yearLength = digits.length - 4
    let at = 0
    numbers = order.map((type) => {
      const length = type === 'year' ? yearLength : 2
      return digits.slice(at, (at += length))
    }) as RegExpMatchArray
  }
  if (!numbers || numbers.length !== 3) return null
  const value = Object.fromEntries(order.map((type, i) => [type, numbers[i]!])) as Record<
    'year' | 'month' | 'day',
    string
  >
  if (value.year.length > 4) return null
  let year = Number(value.year)
  if (value.year.length <= 2) year += 2000
  const date = realDay(year, Number(value.month), Number(value.day))
  return date ? utcIso(date) : null
}

/** The zeros of the digit sets the interface languages may write dates in. */
const ZEROS = [0x30, 0x660, 0x6f0, 0x966, 0xe50, 0xff10]

function digitValue(c: string): string {
  const code = c.codePointAt(0)!
  const zero = ZEROS.find((z) => code >= z && code <= z + 9)
  return zero === undefined ? c : String(code - zero)
}

/** The ISO date `days` later (or earlier). */
export function addDays(iso: string, days: number): string {
  const date = fromIso(iso)
  return utcIso(utc(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + days))
}

/** The ISO date `months` later (or earlier), on the same day or the month's last. */
export function addMonths(iso: string, months: number): string {
  const date = fromIso(iso)
  const year = date.getUTCFullYear()
  const month = date.getUTCMonth() + months
  const last = utc(year, month + 1, 0).getUTCDate()
  return utcIso(utc(year, month, Math.min(date.getUTCDate(), last)))
}
