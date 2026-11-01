// SPDX-License-Identifier: Apache-2.0
// Today's style (docs/spec/styles-site.md, Today's style): which occasion a day shows, the
// address, the movable dates' adapter and the script's size. The functions tested are the
// ones the script carries to the browser.
import { describe, expect, it } from 'vitest'
import {
  FIRST_DATE_ONLY,
  calendarData,
  movableDates,
  movableDays,
  occasionIn,
  themeCss,
  todayOf,
  todayScript,
} from '../src/lib/today.mjs'

/** a script's data: occasions [id, name, template, theme, MMDD, thumbnail] */
function table(movable: Record<string, Record<string, string[]>>, years: [number, number]) {
  const o: [string, string, string, number, string, number][] = [
    ['new-years-day', "New Year's Day", 'website-a', 0, '0101', 1],
    ['world-logic-day', 'World Logic Day', 'website-b', 0, '0114', 0],
    ['pi-day', 'Pi Day', 'website-c', 0, '0314', 0],
    ['christmas', 'Christmas', 'website-d', 0, '1225', 0],
    ['easter', 'Easter', 'website-e', 0, '', 0],
    ['qingming-festival', 'Qingming', 'website-f', 0, '', 0],
    ['summer-solstice', 'Summer Solstice', 'website-g', 0, '', 0],
    ['fathers-day', "Father's Day", 'website-h', 0, '', 0],
    ['thanksgiving', 'Thanksgiving', 'website-i', 0, '', 0],
    ['ramadan', 'Ramadan', 'website-j', 0, '', 0],
    ['world-sleep-day', 'World Sleep Day', 'website-k', 0, '', 0],
  ]
  return {
    l: 'en',
    b: '/styles/',
    u: '/styles/thumb/',
    p: '/?lang=en#/templates/ID',
    s: '/new?template=ID&lang=en',
    F: [['"Inter", system-ui, sans-serif', 'inter']],
    t: [['ffffff'.repeat(8), '000000'.repeat(8), 0, 700, 0, 400, 8, 999, 2, 3]],
    o,
    m: movableDays(
      movable,
      o.map((x) => x[0]),
      years,
    ),
  }
}
const MOVABLE = {
  easter: { '2026': ['04-05', '04-12'], '2027': ['03-28', '05-02'] },
  'qingming-festival': { '2026': ['04-05'] },
  'summer-solstice': { '2026': ['06-21'] },
  'fathers-day': { '2026': ['06-21'] },
  thanksgiving: { '2026': ['11-26', '10-12'] },
  ramadan: { '2030': ['01-05', '12-26'] },
  'world-sleep-day': { '2026': ['03-13'], '2027': ['03-19'] },
}
const D = table(MOVABLE, [2026, 2030])
const id = (i: number) => (i < 0 ? null : D.o[i]![0])
/** a date as the browser reads it locally; its UTC parts say another day */
const local = (y: number, m: number, d: number) =>
  ({
    getFullYear: () => y,
    getMonth: () => m - 1,
    getDate: () => d,
    getUTCFullYear: () => y + 1,
    getUTCMonth: () => 0,
    getUTCDate: () => 1,
  }) as unknown as Date

describe("today's occasion", () => {
  it("today is the visitor's local date, not UTC", () => {
    expect(id(todayOf(D, local(2026, 12, 31)))).toBe(null)
    expect(id(todayOf(D, local(2026, 1, 14)))).toBe('world-logic-day')
    expect(id(todayOf(D, local(2026, 12, 25)))).toBe('christmas')
    // a real Date: its local calendar day
    expect(id(todayOf(D, new Date(2026, 0, 1, 23, 59)))).toBe('new-years-day')
    expect(id(todayOf(D, new Date(2026, 0, 1, 0, 1)))).toBe('new-years-day')
  })

  it('a movable occasion wins over the fixed one, and the major movable one over another', () => {
    // World Sleep Day 2026-03-13 has no fixed rival; Pi Day 03-14 stays fixed
    expect(id(todayOf(D, local(2026, 3, 13)))).toBe('world-sleep-day')
    expect(id(todayOf(D, local(2026, 3, 14)))).toBe('pi-day')
    // Easter (major) over Qingming on 2026-04-05
    expect(id(todayOf(D, local(2026, 4, 5)))).toBe('easter')
    // Father's Day over the solstice on 2026-06-21 (MOVABLE_ORDER)
    expect(id(todayOf(D, local(2026, 6, 21)))).toBe('fathers-day')
    // a movable occasion over a fixed one on the same day
    const rival = table({ ramadan: { '2030': ['12-25'] } }, [2030, 2030])
    expect(rival.o[todayOf(rival, local(2030, 12, 25))]![0]).toBe('ramadan')
  })

  it('only the first date counts for an occasion kept on two dates by two traditions', () => {
    expect(FIRST_DATE_ONLY).toEqual(['easter', 'thanksgiving', 'vesak'])
    expect(id(todayOf(D, local(2026, 4, 12)))).toBe(null)
    expect(id(todayOf(D, local(2027, 5, 2)))).toBe(null)
    expect(id(todayOf(D, local(2026, 11, 26)))).toBe('thanksgiving')
    expect(id(todayOf(D, local(2026, 10, 12)))).toBe(null)
    // an occasion that truly comes twice in a year keeps both
    expect(id(todayOf(D, local(2030, 1, 5)))).toBe('ramadan')
    expect(id(todayOf(D, local(2030, 12, 26)))).toBe('ramadan')
  })

  it('outside the movable data only the fixed-date occasion is shown', () => {
    expect(id(todayOf(D, local(2031, 4, 5)))).toBe(null)
    expect(id(todayOf(D, local(2040, 1, 14)))).toBe('world-logic-day')
    // a year inside the data but outside the window the script carries
    const narrow = table(MOVABLE, [2027, 2027])
    expect(narrow.m['2026']).toBeUndefined()
    expect(todayOf(narrow, local(2026, 4, 5))).toBe(-1)
  })

  it('an occasion in the address wins over today, and ?today picks another day', () => {
    const now = local(2026, 1, 14)
    expect(occasionIn(D, '', now)).toEqual({ i: 1, chosen: false })
    expect(occasionIn(D, '?occasion=christmas&month=2026-12', now)).toEqual({
      i: 3,
      chosen: true,
    })
    expect(occasionIn(D, '?occasion=nothing-like-it', now)).toEqual({ i: 1, chosen: false })
    expect(occasionIn(D, '?today=2026-04-05', now)).toEqual({ i: 4, chosen: false })
    expect(occasionIn(D, '?today=soon', now)).toEqual({ i: 1, chosen: false })
  })

  it('the movable dates come from one adapter that takes a per-year dataset', () => {
    const rows = [
      { id: 'new-years-day', date: '01-01' },
      { id: 'easter', dates: { '2026': ['04-05', '04-12'] } },
    ]
    // Easter: the Western date only
    expect(movableDates(rows)).toEqual({ easter: { '2026': ['04-05'] } })
    const withRamadan = [...rows, { id: 'ramadan', dates: { '2030': ['01-05', '12-26'] } }]
    const full = {
      easter: { '1901': ['04-07', '04-14'], '2100': ['03-28'] },
      ramadan: { '1901': ['12-12'] },
    }
    const dates = movableDates(withRamadan, full)
    expect(dates).toEqual({
      easter: { '1901': ['04-07'], '2100': ['03-28'] },
      ramadan: { '1901': ['12-12'] },
    })
    // an occasion the dataset lacks keeps the vocabulary's dates
    expect(movableDates(withRamadan, { easter: full.easter }).ramadan).toEqual({
      '2030': ['01-05', '12-26'],
    })
    const cal = calendarData(movableDates(withRamadan, { easter: full.easter }))
    expect(cal.y0).toBe(1901)
    expect(cal.y1).toBe(2100)
    expect(cal.d.easter![0]).toBe('0407')
    expect(cal.d.easter![199]).toBe('0328')
    expect(cal.d.easter![1]).toBe('')
    expect(cal.d.ramadan![2030 - 1901]).toBe('0105,1226')
  })

  it("a theme's CSS sets the style variables in both schemes", () => {
    const css = themeCss(D, 0)
    expect(css).toContain('--s-font-display:"Inter", system-ui, sans-serif')
    expect(css).toContain('--s-control:999px')
    expect(css).toContain('--s-ground:#ffffff')
    expect(css).toContain(':root[data-theme=dark]{--s-ground:#000000')
    expect(css).toContain('@media (prefers-color-scheme:dark){:root:not([data-theme=light])')
  })

  it('the today script is small on Home and the calendar data is not in it', () => {
    // the real size is checked on the build (build.test.ts); here, that it runs on its own
    const script = todayScript(D)
    expect(script).not.toContain('import ')
    expect(script).not.toContain('</script')
    const shown: string[] = []
    const fake = {
      location: { search: '?today=2026-01-14' },
      document: {
        documentElement: { setAttribute: (k: string, v: string) => shown.push(`${k}=${v}`) },
        head: { appendChild: () => undefined },
        createElement: () => ({}),
        querySelector: () => null,
      },
    } as Record<string, unknown>
    new Function('window', script)(fake)
    expect(shown).toEqual(['data-today=world-logic-day', 'data-today-shape=ink'])
    expect((fake.gladofficeToday as { i: number }).i).toBe(1)
  })
})
