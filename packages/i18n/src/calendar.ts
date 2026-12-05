// SPDX-License-Identifier: Apache-2.0
// Dates in the interface language (@gladoffice/i18n/calendar): the week's first day, the
// weekday names, a month's grid, and a date written and read in the language's order
// (docs/spec/shell.md, Dates are a shared field; the Calendar viewer's month view). Dates are
// local calendar days; an ISO date is `YYYY-MM-DD`.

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

/** The month's name and year, as the language writes them ("December 2026"). */
export function monthTitle(lang: string, year: number, month: number): string {
  return new Intl.DateTimeFormat(lang, {
    month: 'long',
    year: 'numeric',
    calendar: 'gregory',
  }).format(new Date(year, month, 1))
}

/** The days of a month's grid: whole weeks from `first` (1 Monday … 7 Sunday), local dates. */
export function monthDays(year: number, month: number, first: number): Date[] {
  const start = new Date(year, month, 1)
  const offset = (start.getDay() - (first % 7) + 7) % 7
  const length = new Date(year, month + 1, 0).getDate()
  const weeks = Math.ceil((offset + length) / 7)
  return Array.from({ length: weeks * 7 }, (_, i) => new Date(year, month, 1 - offset + i))
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0')

/** A local date as an ISO date. */
export const isoDate = (date: Date): string =>
  `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

/** An ISO date as a local date, or null when it is not a real day. */
export function fromIsoDate(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!m) return null
  return realDay(+m[1]!, +m[2]!, +m[3]!)
}

function realDay(year: number, month: number, day: number): Date | null {
  const date = new Date(year, month - 1, day)
  date.setFullYear(year)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date
    : null
}

// the Gregorian calendar, as the ISO value (Thai would otherwise count Buddhist years)
const numeric = (lang: string) =>
  new Intl.DateTimeFormat(lang, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    calendar: 'gregory',
  })

/** An ISO date written in the language's numeric order ("12/05/2026", "05.12.2026"); '' when not a day. */
export function formatDate(iso: string, lang: string): string {
  const date = fromIsoDate(iso)
  return date ? numeric(lang).format(date) : ''
}

/**
 * A typed date read in the language's order (day, month and year as numbers, any separators),
 * or as an ISO date; the ISO date, or null when it is not a real day.
 */
export function parseDate(text: string, lang: string): string | null {
  const trimmed = text.trim()
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number) as [number, number, number]
    const date = realDay(y, m, d)
    return date ? isoDate(date) : null
  }
  // digits in another script (Arabic-Indic, Devanagari, Thai…) read as their values
  const digits = trimmed.replace(/\p{Nd}/gu, digitValue)
  const numbers = digits.match(/\d+/g)
  if (!numbers || numbers.length !== 3) return null
  const order = numeric(lang)
    .formatToParts(new Date(2026, 11, 5))
    .map((part) => part.type)
    .filter((type) => type === 'year' || type === 'month' || type === 'day')
  if (order.length !== 3) return null
  const value = Object.fromEntries(order.map((type, i) => [type, numbers[i]!])) as Record<
    'year' | 'month' | 'day',
    string
  >
  let year = Number(value.year)
  // a two-digit year is this century's
  if (value.year.length <= 2) year += 2000
  const date = realDay(year, Number(value.month), Number(value.day))
  return date ? isoDate(date) : null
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
  const date = fromIsoDate(iso)!
  return isoDate(new Date(date.getFullYear(), date.getMonth(), date.getDate() + days))
}

/** The ISO date `months` later (or earlier), on the same day or the month's last. */
export function addMonths(iso: string, months: number): string {
  const date = fromIsoDate(iso)!
  const last = new Date(date.getFullYear(), date.getMonth() + months + 1, 0).getDate()
  return isoDate(
    new Date(date.getFullYear(), date.getMonth() + months, Math.min(date.getDate(), last)),
  )
}
