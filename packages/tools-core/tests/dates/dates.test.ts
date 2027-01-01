// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  addWorkingDays,
  ageOn,
  daysBetween,
  shiftDate,
  spanBetween,
  weekNumber,
  workingDays,
} from '../../src/dates'
import { holidayCalendar } from '../../src/holidays'

const calendar = (code: string, part?: string) =>
  holidayCalendar(
    JSON.parse(
      readFileSync(new URL(`../../src/holidays/data/${code}.json`, import.meta.url), 'utf8'),
    ),
    part,
  )

describe('days between two dates', () => {
  it('counts from one day to the next as one, also over leap days and backwards', () => {
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1)
    expect(daysBetween('2024-02-28', '2024-03-01')).toBe(2)
    expect(daysBetween('2027-01-01', '2026-01-01')).toBe(-365)
    expect(daysBetween('0001-01-01', '9999-12-31')).toBe(3_652_058)
  })

  it('says it in years, months and days', () => {
    const span = (from: string, to: string) => Object.values(spanBetween(from, to)).join(' ')
    expect(span('2026-01-15', '2027-03-20')).toBe('1 2 5')
    expect(span('2026-01-31', '2026-02-28')).toBe('0 0 28')
    expect(span('2026-01-31', '2026-03-01')).toBe('0 1 1')
    expect(span('2024-02-29', '2025-02-28')).toBe('0 11 30')
    expect(span('2024-02-29', '2025-03-01')).toBe('1 0 1')
    expect(span('2026-05-05', '2026-05-05')).toBe('0 0 0')
  })
})

describe('adding and taking away', () => {
  it('keeps to the last day of a shorter month', () => {
    expect(shiftDate('2026-01-31', { months: 1 })).toBe('2026-02-28')
    expect(shiftDate('2024-01-31', { months: 1 })).toBe('2024-02-29')
    expect(shiftDate('2026-03-31', { months: -1 })).toBe('2026-02-28')
    expect(shiftDate('2024-02-29', { years: 1 })).toBe('2025-02-28')
    expect(shiftDate('2024-02-29', { years: 4 })).toBe('2028-02-29')
  })

  it('goes by years and months first, then by weeks and days', () => {
    expect(shiftDate('2026-01-31', { months: 1, days: 1 })).toBe('2026-03-01')
    expect(shiftDate('2026-01-01', { years: 1, months: 2, weeks: 1, days: 3 })).toBe('2027-03-11')
    expect(shiftDate('2026-01-01', { days: -1 })).toBe('2025-12-31')
  })

  it('ends where the calendar does', () => {
    expect(shiftDate('9999-12-31', { days: 1 })).toBeNull()
    expect(shiftDate('0001-01-01', { years: -1 })).toBeNull()
    expect(shiftDate('2026-01-01', { days: 1e12 })).toBeNull()
  })
})

describe('age', () => {
  it('goes up on the birthday', () => {
    expect(ageOn('1990-06-15', '2026-06-14')).toMatchObject({ years: 35, months: 11, days: 30 })
    expect(ageOn('1990-06-15', '2026-06-15')).toMatchObject({
      years: 36,
      months: 0,
      days: 0,
      next: { date: '2027-06-15', days: 365, age: 37 },
    })
    expect(ageOn('2026-06-15', '2026-06-14')).toBeNull()
  })

  it('goes up on 1 March for somebody born on 29 February, but in leap years', () => {
    expect(ageOn('2004-02-29', '2025-02-28')).toMatchObject({
      years: 20,
      next: { date: '2025-03-01', days: 1, age: 21 },
    })
    expect(ageOn('2004-02-29', '2025-03-01')?.years).toBe(21)
    expect(ageOn('2004-02-29', '2027-06-01')?.next?.date).toBe('2028-02-29')
  })

  it('of somebody born on 29 February counts its days from that 1 March on', () => {
    const age = (on: string) => {
      const { years, months, days } = ageOn('2000-02-29', on)!
      return [years, months, days]
    }
    expect(age('2023-02-28')).toEqual([22, 11, 30])
    expect(age('2023-03-01')).toEqual([23, 0, 0])
    expect(age('2023-03-02')).toEqual([23, 0, 1])
    expect(age('2023-03-29')).toEqual([23, 1, 0])
    expect(age('2024-02-29')).toEqual([24, 0, 0])
    expect(age('2024-03-01')).toEqual([24, 0, 1])
  })
})

describe('week numbers', () => {
  it('follow ISO 8601 where the week begins on Monday', () => {
    expect(weekNumber('2026-12-31', 1)).toBe(53)
    expect(weekNumber('2027-01-03', 1)).toBe(53)
    expect(weekNumber('2027-01-04', 1)).toBe(1)
    expect(weekNumber('2024-12-30', 1)).toBe(1)
  })

  it('begin with the week of 1 January elsewhere', () => {
    expect(weekNumber('2026-12-27', 7)).toBe(1)
    expect(weekNumber('2027-01-02', 7)).toBe(1)
    expect(weekNumber('2027-01-03', 7)).toBe(2)
    expect(weekNumber('2026-12-26', 7)).toBe(52)
  })

  it('are right in the first and the last week of the calendar, also for the days a month shows before it', () => {
    expect([1, 6, 7].map((first) => weekNumber('0001-01-01', first))).toEqual([1, 1, 1])
    expect(weekNumber('0000-12-31', 7)).toBe(1)
    expect([1, 6, 7].map((first) => weekNumber('9999-12-31', first))).toEqual([52, 53, 1])
  })
})

describe('working days', () => {
  const count = (code: string, from: string, to: string, part?: string) =>
    workingDays(from, to, calendar(code, part))!

  it('follow China’s days off and make-up working days', () => {
    // 24, 28-30 September; 8, 9 and Saturday the 10th; 12-16 and 19-23 October
    expect(count('CN', '2026-09-24', '2026-10-23')).toMatchObject({ working: 17, madeUp: 1 })
    expect(count('CN', '2026-10-01', '2026-10-07').working).toBe(0)
  })

  it('count both ends, in either order', () => {
    expect(count('US', '2026-07-06', '2026-07-10').working).toBe(5)
    expect(count('US', '2026-07-10', '2026-07-06').working).toBe(5)
  })

  it('take a holiday on a weekend by its day off', () => {
    const week = count('US', '2026-06-29', '2026-07-05')
    expect(week).toMatchObject({ working: 4, weekend: 2 })
    expect(week.holidays.map(({ date }) => date)).toEqual(['2026-07-03'])
  })

  it('know the weekend of the country, on that date', () => {
    expect(count('SA', '2026-03-01', '2026-03-07').working).toBe(5)
    expect(count('SA', '2012-03-03', '2012-03-09').working).toBe(5)
    expect(workingDays('2026-03-06', '2026-03-07', calendar('SA'))?.working).toBe(0)
  })

  it('take a state’s holidays too', () => {
    expect(count('AU', '2026-06-01', '2026-06-30').working).toBe(22)
    expect(count('AU', '2026-06-01', '2026-06-30', 'NSW').working).toBe(21)
  })

  it('say so where the holidays are not known', () => {
    expect(count('FR', '2100-12-31', '2101-01-01').outside).toBe(true)
    expect(count('FR', '2026-01-01', '2026-12-31').outside).toBe(false)
    expect(workingDays('1000-01-01', '2026-01-01', calendar('FR'))).toBeNull()
  })

  it('are added and taken away without the day itself', () => {
    const after = (date: string, n: number, code = 'US') =>
      addWorkingDays(date, n, calendar(code))?.date
    expect(after('2026-07-02', 1)).toBe('2026-07-06')
    expect(after('2026-07-06', -1)).toBe('2026-07-02')
    expect(after('2026-07-04', 0)).toBe('2026-07-04')
    // over the National Day break to the Saturday that is worked
    expect(after('2026-09-30', 3, 'CN')).toBe('2026-10-10')
    expect(after('2026-01-01', 1e9)).toBeUndefined()
  })
})
