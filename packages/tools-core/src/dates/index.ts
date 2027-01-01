// SPDX-License-Identifier: Apache-2.0
// Counting with calendar days (docs/spec/tools.md, Dates). A date is an ISO day, `YYYY-MM-DD`,
// of the years 1 to 9999; a time zone never moves it.
import { addDays, addMonths, isoParts, isoWeekday } from '@gladoffice/i18n/calendar'
import { dayKind, type Holiday, type HolidayCalendar } from '../holidays'

const DAY = 86_400_000

/** days since 1970-01-01 */
const serial = (date: string): number => Date.parse(`${date}T00:00:00Z`) / DAY

/** The days from one date to another: 1 from a day to the next, less than 0 backwards. */
export const daysBetween = (from: string, to: string): number => serial(to) - serial(from)

export interface Span {
  years: number
  months: number
  days: number
}

/**
 * The whole months from a date to a later one, and the days left: from 31 January to 1 March is
 * 1 month (28 February) and 1 day. Of 29 February a year is full on 1 March.
 */
export function spanBetween(from: string, to: string): Span {
  const a = isoParts(from)!
  const b = isoParts(to)!
  let months = (b.year - a.year) * 12 + b.month - a.month
  if (b.day < a.day) months--
  return {
    years: Math.floor(months / 12),
    months: months % 12,
    days: daysBetween(addMonths(from, months), to),
  }
}

/**
 * The date a time later (earlier with numbers below 0): years and months first, which keep the
 * day or take the month's last (31 January and a month is 28 or 29 February), then weeks and
 * days. Null outside the years 1 to 9999.
 */
export function shiftDate(
  date: string,
  { years = 0, months = 0, weeks = 0, days = 0 }: Partial<Span & { weeks: number }>,
): string | null {
  if (Math.abs(years) > 9999 || Math.abs(months) > 120_000) return null
  if (Math.abs(weeks * 7 + days) > 3_660_000) return null
  const month = addMonths(date, years * 12 + months)
  if (!isoParts(month)) return null
  const moved = addDays(month, weeks * 7 + days)
  return isoParts(moved) ? moved : null
}

export interface Age extends Span {
  /** the whole life in days */
  total: number
  /** the next birthday after the day, and the days until it; none after the year 9999 */
  next?: { date: string; days: number; age: number }
}

/** How old somebody is on a day; null before the birth. */
export function ageOn(birth: string, on: string): Age | null {
  const total = daysBetween(birth, on)
  if (total < 0) return null
  const span = spanBetween(birth, on)
  const { year } = isoParts(birth)!
  // the birthday of 29 February in a year without that day is 1 March, a day after the month's last
  const inYear = (text: string) => {
    const day = `${text}-${birth.slice(5)}`
    return isoParts(day) ? day : `${text}-03-01`
  }
  if (!span.months && inYear(on.slice(0, 4)).slice(5) !== birth.slice(5)) span.days--
  const age = span.years + 1
  const date = inYear(String(year + age).padStart(4, '0'))
  return {
    ...span,
    total,
    ...(year + age <= 9999 ? { next: { date, days: daysBetween(on, date), age } } : {}),
  }
}

/**
 * A day's week number where weeks begin on `first` (1 Monday … 7 Sunday): by ISO 8601 from
 * Monday on (week 1 has the year's first Thursday), else week 1 is the one with 1 January.
 */
export function weekNumber(date: string, first: number): number {
  // in days since 1970, a Thursday: a week at either end of the calendar reaches over it
  const day = serial(date)
  const start = day - ((((day + 4 - first) % 7) + 7) % 7)
  // the day of the week that says which year the week belongs to
  const mark = new Date((start + (first === 1 ? 3 : 6)) * DAY)
  const newYear = new Date(mark).setUTCMonth(0, 1)
  return Math.floor((mark.getTime() - newYear) / DAY / 7) + 1
}

export interface WorkingDays {
  working: number
  /** weekend days, less those that are worked */
  weekend: number
  /** days off on what would be a working day, each with its first holiday */
  holidays: Holiday[]
  /** weekend days that are worked */
  madeUp: number
  /** a day lies in a year without data: its holidays are not taken off */
  outside: boolean
}

/** the longest time counted or gone through day by day, 200 years */
export const LONGEST = 73_050

/** The working days from one date to another, both of them counted; null when too far apart. */
export function workingDays(
  from: string,
  to: string,
  calendar: HolidayCalendar,
): WorkingDays | null {
  const [start, end] = from <= to ? [from, to] : [to, from]
  const count = daysBetween(start, end) + 1
  if (count > LONGEST) return null
  const sum: WorkingDays = { working: 0, weekend: 0, holidays: [], madeUp: 0, outside: false }
  let weekday = isoWeekday(start)
  for (let i = 0, date = start; i < count; i++, date = addDays(date, 1), weekday++) {
    const kind = dayKind(calendar, date, weekday % 7)
    const year = Number(date.slice(0, 4))
    if (year < calendar.years[0] || year > calendar.years[1]) sum.outside = true
    if (kind === 'weekend') sum.weekend++
    else if (kind === 'holiday')
      sum.holidays.push(calendar.holidays(year).find((holiday) => holiday.date === date)!)
    else sum.working++
    if (kind === 'made-up') sum.madeUp++
  }
  return sum
}

/**
 * The day that is `count` working days after a date (before it, below 0), which is not counted
 * itself; 0 is the date. Null when that is too far away.
 */
export function addWorkingDays(
  date: string,
  count: number,
  calendar: HolidayCalendar,
): { date: string; outside: boolean } | null {
  const step = count < 0 ? -1 : 1
  let left = Math.abs(count)
  let outside = false
  let at = date
  for (let i = 0; left > 0; i++) {
    at = addDays(at, step)
    if (i >= LONGEST || !isoParts(at)) return null
    const kind = dayKind(calendar, at, isoWeekday(at))
    const year = Number(at.slice(0, 4))
    if (year < calendar.years[0] || year > calendar.years[1]) outside = true
    if (kind === 'work' || kind === 'made-up') left--
  }
  return { date: at, outside }
}
