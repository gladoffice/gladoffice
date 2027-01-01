// SPDX-License-Identifier: Apache-2.0
import { readdirSync, readFileSync } from 'node:fs'
import { addDays, isoParts, isoWeekday } from '@gladoffice/i18n/calendar'
import { isRegion } from '@gladoffice/platform/region'
import { describe, expect, it } from 'vitest'
import {
  dayKind,
  holidayCalendar,
  holidayName,
  holidayParts,
  type HolidayFile,
} from '../../src/holidays'

const folder = new URL('../../src/holidays/data/', import.meta.url)
const codes = readdirSync(folder).map((file) => file.slice(0, -5))
const file = (code: string): HolidayFile =>
  JSON.parse(readFileSync(new URL(`${code}.json`, folder), 'utf8'))

/** the days off in a year that are no weekend anyway */
const workdaysOff = (code: string, year: number, part?: string) => {
  const calendar = holidayCalendar(file(code), part)
  const dates = calendar.holidays(year).map(({ date }) => date)
  return [...new Set(dates)]
    .filter((date) => dayKind(calendar, date, isoWeekday(date)) === 'holiday')
    .map((date) => date.slice(5))
    .join(' ')
}

describe('the holiday files', () => {
  it('are of regions Intl can name, each with its holidays in its years', () => {
    expect(codes.length).toBeGreaterThan(240)
    for (const code of codes) {
      const data = file(code)
      expect(data.code).toBe(code)
      expect(isRegion(code) || code === 'XK', code).toBe(true)
      const parts = [undefined, ...(data.parts ?? []).map(({ id }) => id)]
      for (const part of parts) {
        const calendar = holidayCalendar(data, part)
        for (const year of data.years)
          expect(calendar.holidays(year).length, `${code} ${part} ${year}`).toBeGreaterThan(0)
        for (const { date, names } of calendar.holidays(Math.min(2026, data.years[1]))) {
          expect(isoParts(date), `${code} ${date}`).not.toBeNull()
          expect(names[0] && names[1], `${code} ${date}`).toBeTruthy()
        }
      }
    }
  })

  // https://www.gov.cn/zhengce/zhengceku/202511/content_7047091.htm and, for 2027,
  // https://www.gov.cn/zhengce/zhengceku/202611/content_7085102.htm
  it.each([
    [
      2026,
      '01-01/01-03 02-15/02-23 04-04/04-06 05-01/05-05 06-19/06-21 09-25/09-27 10-01/10-07',
      '01-04 02-14 02-28 05-09 09-20 10-10',
    ],
    [
      2027,
      '01-01/01-03 02-05/02-13 04-03/04-05 05-01/05-05 06-09/06-09 09-15/09-15 10-01/10-07',
      '01-31 02-14 05-08 09-26 10-09',
    ],
  ])('follow the notice of the State Council for %i day by day', (year, off, worked) => {
    const calendar = holidayCalendar(file('CN'))
    const ranges = off.split(' ').map((range) => range.split('/'))
    for (let date = `${year}-01-01`; date <= `${year}-12-31`; date = addDays(date, 1)) {
      const day = date.slice(5)
      const weekday = isoWeekday(date)
      const weekend = weekday === 0 || weekday === 6
      const free = ranges.some(([from, to]) => from! <= day && day <= to!)
      const expected = worked.split(' ').includes(day)
        ? 'made-up'
        : weekend
          ? 'weekend'
          : free
            ? 'holiday'
            : 'work'
      expect(dayKind(calendar, date, weekday), date).toBe(expected)
      // every day of a break is marked as off, its weekends are so anyway
      if (free && !weekend)
        expect(calendar.holidays(year).some((holiday) => holiday.date === date)).toBe(true)
    }
    expect(file('CN').announced).toBeGreaterThanOrEqual(year)
  })

  it('agree with the official lists of other governments', () => {
    // gov.uk/bank-holidays.json
    expect(workdaysOff('GB', 2026)).toBe('01-01 04-03 04-06 05-04 05-25 08-31 12-25 12-28')
    expect(workdaysOff('GB', 2027)).toBe('01-01 03-26 03-29 05-03 05-31 08-30 12-27 12-28')
    expect(workdaysOff('GB', 2025, 'SCT')).toBe(
      '01-01 01-02 04-18 05-05 05-26 08-04 12-01 12-25 12-26',
    )
    // calendrier.api.gouv.fr
    expect(workdaysOff('FR', 2026)).toBe('01-01 04-06 05-01 05-08 05-14 05-25 07-14 11-11 12-25')
    // the Cabinet Office's syukujitsu.csv
    expect(workdaysOff('JP', 2026)).toBe(
      '01-01 01-12 02-11 02-23 03-20 04-29 05-04 05-05 05-06 07-20 08-11 09-21 09-22 09-23 10-12 11-03 11-23',
    )
    // 1823.gov.hk, general holidays; those on a Saturday are weekend days
    expect(workdaysOff('HK', 2025)).toBe(
      '01-01 01-29 01-30 01-31 04-04 04-18 04-21 05-01 05-05 07-01 10-01 10-07 10-29 12-25 12-26',
    )
    // opm.gov, federal holidays
    expect(workdaysOff('US', 2026)).toBe(
      '01-01 01-19 02-16 05-25 06-19 07-03 09-07 10-12 11-11 11-26 12-25',
    )
  })

  // the official pages are beside each correction in tools/holidays.mjs
  it('follow the official list where the source is wrong', () => {
    const days = (code: string, year: number, part?: string) =>
      holidayCalendar(file(code), part)
        .holidays(year)
        .map(({ date }) => date.slice(5))
        .join(' ')
    const names = (code: string, year: number) =>
      holidayCalendar(file(code))
        .holidays(year)
        .map((holiday) => holiday.names[0])
    expect(names('IT', 1976)).toContain('National Unity Day')
    for (const year of [1977, 2024, 2027])
      expect(names('IT', year)).not.toContain('National Unity Day')
    expect(names('IN', 2025)).toContain('Maha Shivaratri')
    expect(names('IN', 2027)).not.toContain('Maha Shivaratri')
    expect(days('AU', 2027, 'VIC')).toContain('06-14 10-01 11-02')
    expect(days('AU', 2027, 'ACT')).toContain('04-25 04-26')
    const spain = (part: string) => days('ES', 2027, part)
    expect(spain('CN')).toBe('01-01 01-06 03-25 03-26 05-01 08-16 10-12 11-01 12-06 12-08 12-25')
    expect(spain('EX')).toBe(
      '01-01 01-06 03-25 03-26 05-01 09-08 10-11 10-12 11-01 12-06 12-08 12-25',
    )
    expect(spain('MD')).toBe(
      '01-01 01-06 03-19 03-25 03-26 05-01 08-16 10-12 11-01 12-06 12-08 12-25',
    )
    expect(spain('PV')).toBe(
      '01-01 01-06 03-25 03-26 03-29 05-01 10-07 10-12 11-01 12-06 12-08 12-25',
    )
    expect(spain('CE')).toBe(
      '01-01 01-06 03-10 03-25 03-26 05-01 05-17 08-05 09-02 10-12 11-01 12-06 12-08 12-25',
    )
  })

  it('give a state its own holidays and leave out those it has not', () => {
    expect(workdaysOff('AU', 2026)).not.toContain('06-08')
    expect(workdaysOff('AU', 2026, 'NSW')).toContain('06-08')
    expect(workdaysOff('AU', 2026, 'nowhere')).toBe(workdaysOff('AU', 2026))
    // Good Friday is no holiday in the canton of Valais
    expect(workdaysOff('CH', 2026, 'VS')).not.toContain('04-03')
    expect(workdaysOff('CH', 2026, 'ZH')).toContain('04-03')
  })

  it('know a weekend that changed', () => {
    const calendar = holidayCalendar(file('SA'))
    expect(calendar.weekend('2012-03-01')).toEqual([4, 5])
    expect(calendar.weekend('2026-03-01')).toEqual([5, 6])
    const weekend = (code: string, date: string) => holidayCalendar(file(code)).weekend(date)
    expect(weekend('HK', '2006-06-30')).toEqual([0])
    expect(weekend('HK', '2027-01-02')).toEqual([0, 6])
    expect(weekend('MR', '2014-09-30')).toEqual([5, 6])
    expect(weekend('MR', '2027-01-02')).toEqual([0, 6])
    expect(weekend('LY', '2027-01-02')).toEqual([5, 6])
  })

  it('mark the days by the moon after the data was made as approximate', () => {
    const calendar = holidayCalendar(file('TR'))
    const feast = (year: number) =>
      calendar.holidays(year).find(({ names }) => names[0].startsWith('Eid al-Fitr'))
    expect(feast(2026)?.approximate).toBe(false)
    expect(feast(2029)?.approximate).toBe(true)
    expect(calendar.holidays(2029)[0]?.approximate).toBe(false)
  })

  it('call Macau so, and no region by another name than the list', () => {
    const text = JSON.stringify(codes.map(file))
    expect(text).not.toMatch(
      /Macao|SAR China|Taiwan, |Province of China|中国台湾|中国香港|中国澳门/,
    )
  })
})

describe('a holiday’s name', () => {
  const easter: [string, string, string, string] = [
    'Easter Monday',
    '复活节星期一',
    '復活節星期一',
    'Lundi de Pâques',
  ]

  it('is English or Chinese with the local one beside it', () => {
    const local = { name: 'Lundi de Pâques', lang: 'fr' }
    expect(holidayName(easter, 'en', 'fr')).toEqual({
      name: 'Easter Monday',
      lang: 'en',
      beside: local,
    })
    expect(holidayName(easter, 'zh', 'fr').name).toBe('复活节星期一')
    expect(holidayName(easter, 'zh-TW', 'fr').name).toBe('復活節星期一')
  })

  it('is the local one with the English one beside it in every other language', () => {
    expect(holidayName(easter, 'de', 'fr')).toMatchObject({
      name: 'Lundi de Pâques',
      beside: { name: 'Easter Monday', lang: 'en' },
    })
    expect(holidayName(easter, 'fr', 'fr')).toEqual({ name: 'Lundi de Pâques', lang: 'fr' })
    expect(holidayName(['Labor Day', '劳动节'], 'de', 'en')).toEqual({
      name: 'Labor Day',
      lang: 'en',
    })
  })

  it('and a state’s are in English or Chinese', () => {
    expect(holidayParts(file('DE'), 'en')).toContainEqual({ value: 'BY', label: 'Bavaria' })
    expect(holidayParts(file('DE'), 'zh')).toContainEqual({ value: 'BY', label: '巴伐利亚州' })
    expect(holidayParts(file('FR'), 'en').length).toBeGreaterThan(5)
    expect(holidayParts(file('AT'), 'en')).toEqual([])
  })
})
