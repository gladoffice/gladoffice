// SPDX-License-Identifier: Apache-2.0
// Today's style (docs/spec/styles-site.md, Today's style): which occasion a day shows, the
// address, the movable dates' adapter, the theme stylesheet and the inline head script. The
// functions tested are the ones the script carries to the browser.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { contrast } from '../../../packages/stylepick/src/core/color'
import {
  FIRST_DATE_ONLY,
  calendarData,
  movableDates,
  movableDays,
  pickToday,
  themeSheet,
  todayHead,
} from '../src/lib/today.mjs'

const MOVABLE_IDS = [
  'easter',
  'qingming-festival',
  'summer-solstice',
  'fathers-day',
  'thanksgiving',
  'ramadan',
  'world-sleep-day',
]
const MOVABLE = {
  easter: { '2026': ['04-05', '04-12'], '2027': ['03-28', '05-02'] },
  'qingming-festival': { '2026': ['04-05'] },
  'summer-solstice': { '2026': ['06-21'] },
  'fathers-day': { '2026': ['06-21'] },
  thanksgiving: { '2026': ['11-26', '10-12'] },
  ramadan: { '2030': ['01-05', '12-26'] },
  'world-sleep-day': { '2026': ['03-13'], '2027': ['03-19'] },
}
/** the head's table (`T` in lib/today.mjs) */
function table(movable: Record<string, Record<string, string[]>>, years: [number, number]) {
  return {
    b: '/styles/t/abc/',
    m: movableDays(movable, MOVABLE_IDS, years),
  }
}
const T = table(MOVABLE, [2026, 2030])
/** the sheet a day shows: a movable occasion's id, else the date's MMDD */
const id = (now: Date, search = '', t = T) => pickToday(t, now, search).key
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
    expect(id(local(2026, 12, 31))).toBe('1231')
    expect(id(local(2026, 1, 14))).toBe('0114')
    expect(id(local(2028, 2, 29))).toBe('0229')
    expect(id(local(2026, 3, 14))).toBe('0314')
    // a real Date: its local calendar day
    expect(id(new Date(2026, 0, 1, 23, 59))).toBe('0101')
    expect(id(new Date(2026, 0, 1, 0, 1))).toBe('0101')
  })

  it('a movable occasion wins over the fixed one, and the major movable one over another', () => {
    expect(id(local(2026, 3, 13))).toBe('world-sleep-day')
    // Easter (major) over Qingming on 2026-04-05
    expect(id(local(2026, 4, 5))).toBe('easter')
    // Father's Day over the solstice on 2026-06-21 (MOVABLE_ORDER)
    expect(id(local(2026, 6, 21))).toBe('fathers-day')
    // a movable occasion over a fixed one on the same day
    const rival = table({ ramadan: { '2030': ['12-25'] } }, [2030, 2030])
    expect(id(local(2030, 12, 25), '', rival)).toBe('ramadan')
  })

  it('only the first date counts for an occasion kept on two dates by two traditions', () => {
    expect(FIRST_DATE_ONLY).toEqual(['easter', 'thanksgiving', 'vesak'])
    expect(id(local(2026, 4, 12))).toBe('0412')
    expect(id(local(2027, 5, 2))).toBe('0502')
    expect(id(local(2026, 11, 26))).toBe('thanksgiving')
    expect(id(local(2026, 10, 12))).toBe('1012')
    // an occasion that truly comes twice in a year keeps both
    expect(id(local(2030, 1, 5))).toBe('ramadan')
    expect(id(local(2030, 12, 26))).toBe('ramadan')
  })

  it('outside the movable data only the fixed-date occasion is shown', () => {
    expect(id(local(2031, 4, 5))).toBe('0405')
    expect(id(local(2040, 1, 14))).toBe('0114')
    // a year outside the years the table carries
    const narrow = table(MOVABLE, [2027, 2027])
    expect(narrow.m['2026']).toBeUndefined()
    expect(id(local(2026, 4, 5), '', narrow)).toBe('0405')
  })

  it('an occasion in the address wins over today, and ?today picks another day', () => {
    const now = local(2026, 1, 14)
    expect(pickToday(T, now, '')).toEqual({ key: '0114', chosen: false })
    expect(pickToday(T, now, '?occasion=christmas&month=2026-12')).toEqual({
      key: 'christmas',
      chosen: true,
    })
    expect(pickToday(T, now, '?month=2026-12&occasion=easter')).toEqual({
      key: 'easter',
      chosen: true,
    })
    // not an id: ignored (an unknown id loads no sheet, and the line takes data-today away)
    expect(pickToday(T, now, '?occasion=../x')).toEqual({ key: '0114', chosen: false })
    expect(pickToday(T, now, '?today=2026-04-05')).toEqual({ key: 'easter', chosen: false })
    expect(pickToday(T, now, '?today=soon')).toEqual({ key: '0114', chosen: false })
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
    expect(movableDates(withRamadan, full)).toEqual({
      easter: { '1901': ['04-07'], '2100': ['03-28'] },
      ramadan: { '1901': ['12-12'] },
    })
    // an occasion the dataset lacks keeps the vocabulary's dates
    expect(movableDates(withRamadan, { easter: full.easter }).ramadan).toEqual({
      '2030': ['01-05', '12-26'],
    })
    const cal = calendarData(movableDates(withRamadan, { easter: full.easter }))
    expect([cal.y0, cal.y1]).toEqual([1901, 2100])
    expect(cal.d.easter![0]).toBe('0407')
    expect(cal.d.easter![199]).toBe('0328')
    expect(cal.d.easter![1]).toBe('')
    expect(cal.d.ramadan![2030 - 1901]).toBe('0105,1226')
  })

  it("an occasion's stylesheet sets the style variables in both schemes and the line's data", () => {
    const set = (hex: string) =>
      Object.fromEntries(
        ['ground', 'surface', 'text', 'muted', 'primary', 'accent', 'accent2', 'line'].map((r) => [
          r,
          hex,
        ]),
      )
    const css = themeSheet({
      theme: {
        light: set('#ffffff'),
        dark: set('#000000'),
        display: { weight: 700 },
        body: { weight: 400 },
        radius: 8,
        control: 999,
        line: 2,
        shape: 'brutal',
      },
      display: '"Inter", system-ui, sans-serif',
      body: '"Inter", system-ui, sans-serif',
      fonts: ['/styles/f/inter.css'],
      id: 'halloween',
      template: 'website-x',
      thumb: true,
      names: { en: 'Halloween', fr: 'Halloween « fête »', zh: '万圣节' },
    })
    expect(css.startsWith('@import url("/styles/f/inter.css");')).toBe(true)
    expect(css).toContain('--s-font-display:"Inter", system-ui, sans-serif')
    expect(css).toContain('--s-control:999px')
    expect(css).toContain('--today-shadow:4px 4px 0 var(--t);')
    expect(css).toContain('--today-id:"halloween";--today-template:"website-x";--today-thumb:1;')
    expect(css).toContain('--today-name-zh:"万圣节";')
    expect(css).toContain(':root[data-theme=dark]{--s-ground:#000000')
    expect(css).toContain('@media (prefers-color-scheme:dark){:root:not([data-theme=light])')
  })

  it('the head script is small and writes the theme stylesheet before the body', () => {
    expect(new TextEncoder().encode(todayHead(T)).length).toBeLessThan(4096)
    const script = todayHead(T)
    expect(script).not.toContain('</script')
    const written: string[] = []
    const marks: string[] = []
    const fake = {
      location: { search: '?today=2027-01-14' },
      document: {
        documentElement: { setAttribute: (k: string, v: string) => marks.push(`${k}=${v}`) },
        write: (html: string) => written.push(html),
      },
    } as Record<string, unknown>
    new Function('window', script)(fake)
    expect(marks).toEqual(['data-today=0114'])
    expect(written).toEqual([
      '<link rel="stylesheet" id="today-theme" href="/styles/t/abc/0114.css">',
    ])
    expect((fake.gladofficeToday as { id: string }).id).toBe('0114')
  })
})

describe("today's style on form fields", () => {
  const css = readFileSync(join(__dirname, '..', 'src', 'styles', 'site.css'), 'utf8')
  const tokens = readFileSync(
    join(__dirname, '..', '..', '..', 'packages', 'ui', 'src', 'tokens.css'),
    'utf8',
  )
  /** a token's value in the light set (`:root`) or the dark one (`[data-theme='dark']`) */
  const token = (name: string, dark: boolean) => {
    const block = dark ? tokens.slice(tokens.indexOf("[data-theme='dark'] {")) : tokens
    const hex = block.match(new RegExp(`\\s${name}:\\s*#([0-9a-f]{3,6});`))![1]!
    return '#' + (hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex)
  }

  it('fields keep the neutral surface and text under a theme, the theme only on the border', () => {
    expect(css).toContain('--field-bg: var(--surface);')
    expect(css).toContain('--field-fg: var(--text-primary);')
    const rule = css.match(
      /:root\[data-today\] :is\(\.search input, \.browse-search input, \.browse-field select, \.calendar select\) \{([^}]*)\}/,
    )
    expect(rule, 'the fields rule').not.toBeNull()
    expect(rule![1]).toContain('background: var(--field-bg);')
    expect(rule![1]).toContain('color: var(--field-fg);')
    expect(rule![1]).not.toContain('border')
  })

  it('the neutral field text meets WCAG AA in light and dark', () => {
    for (const dark of [false, true]) {
      for (const bg of ['--surface', '--hover'])
        for (const fg of ['--text-primary', '--text-secondary'])
          expect(
            contrast(token(fg, dark), token(bg, dark)),
            `${fg} on ${bg} ${dark ? 'dark' : 'light'}`,
          ).toBeGreaterThanOrEqual(4.5)
    }
  })
})
