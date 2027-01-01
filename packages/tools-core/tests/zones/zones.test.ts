// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  changeNear,
  changesIn,
  clockAt,
  commonWork,
  dayOf,
  daysApart,
  isZone,
  momentOf,
  momentText,
  offsetAt,
  offsetText,
  workIn,
} from '../../src/zones'

const HOUR = 3_600_000
const utc = (text: string) => Date.parse(`${text}Z`)
const hours = ({ from, to }: { from: number; to: number }) => (to - from) / HOUR

describe('offsets', () => {
  it('are right for half-hour and quarter-hour zones', () => {
    const at = utc('2027-01-01T12:00')
    expect(
      ['Asia/Calcutta', 'Asia/Katmandu', 'America/St_Johns', 'Pacific/Marquesas', 'Etc/UTC'].map(
        (zone) => offsetText(offsetAt(zone, at)),
      ),
    ).toEqual(['UTC+5:30', 'UTC+5:45', 'UTC−3:30', 'UTC−9:30', 'UTC'])
    expect(offsetText(offsetAt('Pacific/Chatham', at))).toBe('UTC+13:45')
    expect(clockAt('Asia/Katmandu', at)).toEqual({ day: '2027-01-01', minutes: 17 * 60 + 45 })
  })
  it('hold for a moment within a second and before 1970', () => {
    expect(offsetAt('Europe/Paris', utc('2027-01-01T12:00') + 999)).toBe(60)
    expect(offsetAt('Europe/Paris', utc('1969-07-01T12:00') - 1)).toBe(60)
  })
})

describe('the date line', () => {
  const at = utc('2027-01-01T10:30')
  it('puts two days between its sides', () => {
    expect(clockAt('Pacific/Kiritimati', at).day).toBe('2027-01-02')
    expect(clockAt('Pacific/Niue', at).day).toBe('2026-12-31')
    expect(daysApart('Pacific/Kiritimati', 'Pacific/Niue', at)).toBe(2)
    expect(daysApart('Pacific/Niue', 'Europe/Paris', at)).toBe(-1)
  })
  it('a day left out by a change of side still has hours to show', () => {
    expect(hours(dayOf('Pacific/Apia', '2011-12-30'))).toBe(24)
    const two = { from: utc('2011-12-29T10:00'), to: utc('2012-01-01T10:00') }
    const starts = workIn('Pacific/Apia', two).map(({ from }) => from)
    expect(new Set(starts).size).toBe(starts.length)
  })
})

describe('days whose clocks change', () => {
  it('have 23 and 25 hours', () => {
    expect(hours(dayOf('Europe/Paris', '2027-03-28'))).toBe(23)
    expect(hours(dayOf('Europe/Paris', '2027-10-31'))).toBe(25)
    expect(hours(dayOf('Australia/Lord_Howe', '2027-04-04'))).toBe(24.5)
    expect(hours(dayOf('Europe/Paris', '2027-01-01'))).toBe(24)
  })
  it('are whole at both ends of the calendar too', () => {
    for (const day of ['0001-01-01', '9999-12-31']) {
      const span = dayOf('Europe/Paris', day)
      expect(hours(span)).toBe(24)
      expect(commonWork(['Europe/Paris', 'Pacific/Kiritimati'], span)).toBeDefined()
      expect(changeNear('Europe/Paris', span.from)).toBeUndefined()
    }
  })
  it('begin at one when midnight is skipped', () => {
    const { from } = dayOf('Africa/Cairo', '2027-04-30')
    expect(clockAt('Africa/Cairo', from)).toEqual({ day: '2027-04-30', minutes: 60 })
    expect(hours(dayOf('Africa/Cairo', '2027-04-30'))).toBe(23)
  })
  it('a skipped time is after the change, a doubled one the first', () => {
    const at = (zone: string, day: string, hour: number) => momentOf(zone, day, hour * 60 + 30)
    expect(at('Europe/Paris', '2027-03-28', 2)).toBe(utc('2027-03-28T01:30'))
    expect(at('Europe/Paris', '2027-10-31', 2)).toBe(utc('2027-10-31T00:30'))
    expect(at('America/New_York', '2027-03-14', 2)).toBe(utc('2027-03-14T07:30'))
    expect(at('America/New_York', '2027-11-07', 1)).toBe(utc('2027-11-07T05:30'))
  })
  it('keep their working hours', () => {
    const work = workIn('Europe/Paris', dayOf('Europe/Paris', '2027-03-28'))
    expect(work).toEqual([{ from: utc('2027-03-28T07:00'), to: utc('2027-03-28T16:00') }])
  })
})

describe('working hours', () => {
  const day = dayOf('Europe/Paris', '2027-01-04')
  it('of a far zone fall on two days', () => {
    expect(workIn('Pacific/Auckland', day)).toEqual([
      { from: utc('2027-01-03T23:00'), to: utc('2027-01-04T05:00') },
      { from: utc('2027-01-04T20:00'), to: utc('2027-01-04T23:00') },
    ])
    expect(workIn('America/Los_Angeles', day)).toEqual([
      { from: utc('2027-01-03T23:00'), to: utc('2027-01-04T02:00') },
      { from: utc('2027-01-04T17:00'), to: utc('2027-01-04T23:00') },
    ])
  })
  it('in common are found to the quarter of an hour, or there are none', () => {
    expect(commonWork(['Europe/Paris', 'Asia/Katmandu'], day)).toEqual([
      { from: utc('2027-01-04T08:00'), to: utc('2027-01-04T12:15') },
    ])
    expect(commonWork(['Europe/Paris', 'America/Los_Angeles'], day)).toEqual([])
  })
})

describe('clock changes', () => {
  it('are found to the minute, in order', () => {
    const year = { from: utc('2027-01-01T00:00'), to: utc('2028-01-01T00:00') }
    expect(changesIn('Europe/London', year)).toEqual([
      { at: utc('2027-03-28T01:00'), before: 0, after: 60 },
      { at: utc('2027-10-31T01:00'), before: 60, after: 0 },
    ])
    expect(
      changesIn('Australia/Lord_Howe', year).map(({ before, after }) => after - before),
    ).toEqual([-30, 30])
    expect(changesIn('Asia/Tokyo', year)).toEqual([])
  })
  it('at midnight belong to the day they begin', () => {
    const changes = (day: string) => changesIn('Asia/Beirut', dayOf('Asia/Beirut', day))
    expect(changes('2026-03-28')).toEqual([])
    expect(changes('2026-03-29')).toEqual([
      { at: utc('2026-03-28T22:00'), before: 120, after: 180 },
    ])
  })
  it('near a date are told two weeks before and after', () => {
    const near = (day: string) => changeNear('Europe/Paris', utc(`${day}T12:00`))?.at
    const change = utc('2027-03-28T01:00')
    expect(near('2027-03-15')).toBe(change)
    expect(near('2027-04-10')).toBe(change)
    expect(near('2027-03-01')).toBeUndefined()
    expect(near('2027-04-20')).toBeUndefined()
  })
})

it('knows which zones exist', () => {
  expect(isZone('Asia/Tokyo')).toBe(true)
  expect(isZone('Mars/Base')).toBe(false)
})

it('writes a moment in all zones', () => {
  const places = [
    { zone: 'Europe/Paris', city: 'Paris' },
    { zone: 'Asia/Tokyo', city: 'Tokyo' },
  ]
  expect(momentText(places, utc('2027-01-01T17:00'), 'en').replaceAll('\u202f', ' ')).toBe(
    'Paris: Friday, January 1, 2027 at 6:00 PM (UTC+1)\nTokyo: Saturday, January 2, 2027 at 2:00 AM (UTC+9)',
  )
})
