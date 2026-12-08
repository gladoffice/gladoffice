// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The calendar's day card (docs/spec/styles-site.md, Today's style, The calendar).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Calendar from '../src/components/Calendar.svelte'
import { pick } from './select-helpers'
import en from '../src/i18n/en'
import { cardDay, dayRows, occasionsOn, showMonth, type CalendarData } from '../src/lib/day-card'
import { occasion } from '../src/lib/occasion.svelte'
import { dayStrings, occasionStrings } from '../src/lib/strings'
import { CHOICE_KEY, themeSheet } from '../src/lib/today.mjs'

const TABLES = join(__dirname, '..', '..', '..', 'packages', 'templates', 'occasions', 'calendars')
const table = (file: string) => JSON.parse(readFileSync(join(TABLES, file), 'utf8'))
/** a language's calendar data as the build writes it, with three occasions */
const DATA: CalendarData = {
  y0: 2025,
  y1: 2027,
  d: { easter: ['0420', '0405', '0328'] },
  tb: '/styles/thumb/__ID__.webp',
  o: [
    ['halloween', 'Halloween', '1031'],
    ['all-saints-day', 'All Saints’ Day', '1101'],
    ['world-vegan-day', 'World Vegan Day', '1101'],
    ['easter', 'Easter', ''],
  ],
  c: {
    cn: table('chinese-lunar-1901-2100.json'),
    hj: table('hijri-umalqura-1356-1500.json'),
    st: table('solar-terms-1901-2100.json'),
  },
}
const S = dayStrings(en)
const rowsOf = (iso: string, lang = 'en') =>
  Object.fromEntries(dayRows(iso, lang, S, DATA.c).map((r) => [r.label, r.value]))

describe('the card’s day', () => {
  it("the card's day is today, the chosen occasion's day, or today in the default look", () => {
    const today = { day: '2026-11-01', date: '' }
    expect(cardDay({ ...today, mode: 'today', current: { id: 'all-saints-day' } }, DATA)).toBe(
      '2026-11-01',
    )
    expect(
      cardDay({ ...today, mode: 'chosen', current: { id: 'easter' }, date: '2025-04-20' }, DATA),
    ).toBe('2025-04-20')
    // chosen from an address, without a day: its first date in today's year
    expect(cardDay({ ...today, mode: 'chosen', current: { id: 'easter' } }, DATA)).toBe(
      '2026-04-05',
    )
    expect(cardDay({ ...today, mode: 'chosen', current: { id: 'halloween' } }, DATA)).toBe(
      '2026-10-31',
    )
    expect(cardDay({ ...today, mode: 'none', current: null }, DATA)).toBe('2026-11-01')
  })

  it('the card lists the other occasions of its day', () => {
    expect(occasionsOn(DATA, '2026-11-01').map((i) => DATA.o[i]![0])).toEqual([
      'all-saints-day',
      'world-vegan-day',
    ])
    expect(occasionsOn(DATA, '2026-04-05').map((i) => DATA.o[i]![0])).toEqual(['easter'])
    expect(occasionsOn(DATA, '2027-04-05')).toEqual([])
    expect(occasionsOn(undefined, '2026-11-01')).toEqual([])
  })

  it('the card offers show-month only for a template on another month', () => {
    const chosen = {
      mode: 'chosen' as const,
      current: { id: 'easter' },
      date: '2026-04-05',
      day: '2026-11-01',
    }
    expect(showMonth(chosen, '2026-04-05', 2026, 3)).toBe(false)
    expect(showMonth(chosen, '2026-04-05', 2026, 10)).toBe(true)
    expect(showMonth(chosen, '2026-04-05', 2025, 3)).toBe(true)
    expect(showMonth({ ...chosen, mode: 'none', current: null }, '2026-11-01', 2025, 3)).toBe(false)
  })
})

describe('the card’s calendars', () => {
  it('the card shows the day in the Chinese, Islamic, Hebrew, Persian and Indian calendars', () => {
    expect(rowsOf('2026-10-31')).toEqual({
      'Chinese calendar': 'Month 9, day 22',
      'Islamic (Umm al-Qura)': 'Jumada I 20, 1448',
      Hebrew: '20 Heshvan 5787',
      'Persian (Solar Hijri)': 'Aban 9, 1405',
      'Indian national (Saka)': 'Kartika 9, 1948',
    })
    // Chinese numerals in Chinese, a leap month, the twelfth month (la, traditional in zh-TW)
    const zh = (iso: string, lang = 'zh') =>
      dayRows(
        iso,
        lang,
        { ...S, lunar: '{month}月{day}', lunarLeap: '闰{month}月{day}' },
        DATA.c,
      )[0]!.value
    expect(zh('2026-10-31')).toBe('九月廿二')
    expect(zh('2026-10-10')).toBe('九月初一')
    expect(zh('2025-08-01')).toBe('闰六月初八')
    expect(zh('2025-08-01', 'zh-TW')).toBe('閏六月初八')
    expect(zh('2026-02-16')).toBe('腊月廿九')
    expect(zh('2026-02-16', 'zh-TW')).toBe('臘月廿九')
    expect(zh('2026-02-17')).toBe('正月初一')
    expect(zh('2026-01-04')).toBe('冬月十六')
    expect(zh('2026-11-08')).toBe('九月三十')
    expect(rowsOf('2025-08-01')['Chinese calendar']).toBe('Leap month 6, day 8')
    // without the tables (still loading): the Intl calendars only
    expect(dayRows('2026-10-31', 'en', S, undefined).map((r) => r.label)).toEqual([
      'Hebrew',
      'Persian (Solar Hijri)',
      'Indian national (Saka)',
    ])
  })

  it('the Hebrew, Persian, Indian and Islamic months are named, never numbered', () => {
    // Chinese, Japanese and Korean number these months in Intl: the English month name instead
    for (const lang of ['zh', 'zh-TW', 'ja', 'ko', 'en', 'fr', 'de']) {
      const rows = rowsOf('2026-10-31', lang)
      // a month name: a word of letters
      expect(rows.Hebrew, lang).toMatch(/\p{L}{4,}/u)
      for (const [label, value] of Object.entries(rows))
        if (label !== 'Chinese calendar' && label !== 'Japanese era')
          expect(value, `${lang} ${label}`).not.toMatch(/\d\s*[月월]|^\d+[./]\d+[./]\d+$/)
    }
    expect(rowsOf('2026-10-31', 'zh').Hebrew).toBe('5787年 Heshvan 20日')
    expect(rowsOf('2026-10-31', 'ko')['Persian (Solar Hijri)']).toBe('1405년 Aban 9일')
    expect(rowsOf('2026-10-31', 'ja')['Indian national (Saka)']).toBe('1948年 Kartika 9日')
  })

  it('the solar term and the Japanese era show only where they apply', () => {
    expect(rowsOf('2026-11-07')['Solar term']).toBe('Start of Winter')
    expect(rowsOf('2026-11-06')['Solar term']).toBeUndefined()
    // 1979's Major Cold on its published day
    expect(rowsOf('1979-01-21')['Solar term']).toBe('Major Cold')
    expect(rowsOf('2026-11-07')['Japanese era']).toBeUndefined()
    expect(rowsOf('2026-11-07', 'ja')['Japanese era']).toBe('令和8年')
    expect(rowsOf('2019-04-30', 'ja')['Japanese era']).toBe('平成31年')
  })

  it('the Umm al-Qura date shows only within 1937-2077', () => {
    const islamic = (iso: string) => rowsOf(iso)['Islamic (Umm al-Qura)']
    expect(islamic('1937-03-13')).toBeUndefined()
    expect(islamic('1937-03-14')).toBe('Muharram 1, 1356')
    expect(islamic('2077-11-16')).toMatch(/^Dhuʻl-Hijjah \d+, 1500$/)
    expect(islamic('2077-11-17')).toBeUndefined()
    // the Chinese date, the Hebrew and the others run on
    expect(rowsOf('1920-01-01')['Chinese calendar']).toBeTruthy()
    expect(rowsOf('1920-01-01').Hebrew).toBeTruthy()
  })
})

/** an occasion's sheet as the build writes it */
const sheet = (id: string, name: string) =>
  themeSheet({
    theme: {
      light: {},
      dark: {},
      display: { weight: 700 },
      body: { weight: 400 },
      radius: 8,
      control: 999,
      line: 2,
      shape: 'soft',
    },
    display: 'serif',
    body: 'sans-serif',
    fonts: [],
    id,
    template: `website-${id}`,
    names: { en: name },
  })
const SHEETS: Record<string, string> = {
  'all-saints-day': sheet('all-saints-day', 'All Saints’ Day'),
  '1101': sheet('all-saints-day', 'All Saints’ Day'),
  halloween: sheet('halloween', 'Halloween'),
  easter: sheet('easter', 'Easter'),
  'world-vegan-day': sheet('world-vegan-day', 'World Vegan Day'),
}
const LINKS = {
  preview: '/?lang=en#/templates/__ID__',
  use: '/new?template=__ID__&lang=en',
  style: '/styles/__ID__',
  calendarPage: '/styles/calendar',
}

/** the calendar page on 2026-11-01 (today's template All Saints' Day), as the head left it */
async function calendarPage(pick: Record<string, unknown> = { key: '1101' }, search = '') {
  history.replaceState(null, '', `/styles/calendar${search}`)
  ;(window as unknown as { gladofficeToday: unknown }).gladofficeToday = {
    b: '/styles/t/abc/',
    chosen: false,
    date: '',
    today: '1101',
    day: '2026-11-01',
    ...pick,
  }
  render(Calendar, {
    lang: 'en',
    data: '/styles/t/calendar-en.json',
    strings: {
      previous: en.calendarPreviousMonth,
      next: en.calendarNextMonth,
      thisMonth: en.calendarThisMonth,
      month: en.calendarMonth,
      year: en.calendarYear,
      show: en.calendarShow,
      card: en.dayCard,
      also: en.dayAlso,
      on: en.dayOn,
      showAll: en.dayShowAll,
    },
    dayStrings: S,
    occasionStrings: occasionStrings(en),
    links: LINKS,
  })
  await waitFor(() => expect(screen.getByRole('complementary')).toBeTruthy())
  // the data loaded: the lunar row is drawn
  await waitFor(() => expect(screen.getByText('Chinese calendar')).toBeTruthy())
}
const heading = () => document.querySelector('.calendar-live')!.textContent
const card = () => screen.getByRole('complementary', { name: 'Day of the template in use' })
/** the card's actions, in order, without their hidden "(opens in a new tab)" */
const actions = () =>
  [...card().querySelectorAll<HTMLElement>('.occasion-item, .occasion-button')].map((el) => {
    // the template's buttons by their full names (their tooltips)
    if (el.classList.contains('occasion-button')) return el.title
    const copy = el.cloneNode(true) as HTMLElement
    copy.querySelectorAll('.sr').forEach((sr) => sr.remove())
    return copy.textContent!.replace(/\s+/g, ' ').trim()
  })

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.endsWith('calendar-en.json')) return new Response(JSON.stringify(DATA))
      const key = /\/([a-z0-9-]+)\.css$/.exec(url)?.[1] ?? ''
      return SHEETS[key] ? new Response(SHEETS[key]) : new Response('', { status: 404 })
    }),
  )
})
afterEach(() => {
  cleanup()
  occasion.backToToday()
  vi.unstubAllGlobals()
})

// the page's one occasion state reads the head once: these tests share it, in this order
describe('the calendar page', () => {
  it('the card offers show-month, the default look and back to today only when they apply', async () => {
    await calendarPage()
    // today's template on today's month: no show-month, no way back (it is today's)
    expect(card().querySelector('.day-name')!.textContent).toBe('All Saints’ Day')
    expect(card().querySelector('.day-number')!.textContent).toBe('1')
    expect(actions()).toEqual([
      'Use the default look (no occasion)',
      'Preview the “All Saints’ Day” website template in GladOffice',
      'Use the “All Saints’ Day” website template in GladOffice',
    ])
    // one row: its label after the GladOffice mark, then Preview and the filled Use
    const row = card().querySelector('.g-open')!
    expect(row.querySelector('.occasion-open-label')!.textContent).toBe(
      '“All Saints’ Day” website template in GladOffice:',
    )
    expect(row.querySelector('.glad-mark')!.getAttribute('aria-hidden')).toBe('true')
    expect([...row.querySelectorAll('.occasion-button')].map((b) => b.textContent)).toEqual([
      'Preview',
      'Use',
    ])
    expect(row.querySelector('.occasion-button.primary')!.textContent).toBe('Use')
    // the other occasion of the day, a button that chooses it with this day
    expect(screen.getByText('Also on this day')).toBeTruthy()
    const others = card().querySelectorAll('.day-others button')
    expect([...others].map((b) => b.textContent)).toEqual(['World Vegan Day'])

    // a chosen occasion on another month: show-month and back to today
    await fireEvent.click(screen.getByRole('button', { name: 'Previous month' }))
    expect(heading()).toBe('October 2026')
    await fireEvent.click(screen.getByRole('button', { name: 'Halloween' }))
    await waitFor(() => expect(card().querySelector('.day-name')!.textContent).toBe('Halloween'))
    expect(localStorage.getItem(CHOICE_KEY)).toBe('halloween|2026-10-31')
    expect(card().querySelector('.day-thumb')!.getAttribute('src')).toBe(
      '/styles/thumb/website-halloween.webp',
    )
    expect(actions()).toEqual([
      'Use the default look (no occasion)',
      'Back to today’s template “All Saints’ Day”',
      'Preview the “Halloween” website template in GladOffice',
      'Use the “Halloween” website template in GladOffice',
    ])
    await fireEvent.click(screen.getByRole('button', { name: 'Next month' }))
    expect(heading()).toBe('November 2026')
    const show = screen.getByRole('link', { name: 'Show this occasion’s month' })
    expect(show.getAttribute('href')).toBe('?month=2026-10')
    await fireEvent.click(show)
    expect(heading()).toBe('October 2026')
    expect(screen.queryByRole('link', { name: 'Show this occasion’s month' })).toBeNull()

    // the default look: today's day, said so, and back to today as the one filled button
    await fireEvent.click(
      screen.getByRole('button', { name: 'Use the default look (no occasion)' }),
    )
    await waitFor(() => expect(card().querySelector('.day-none')).not.toBeNull())
    expect(card().querySelector('.day-number')!.textContent).toBe('1')
    // the day's other occasions, not today's, which the one filled button offers
    expect(screen.getByText('Templates on this day')).toBeTruthy()
    expect([...card().querySelectorAll('.day-others button')].map((b) => b.textContent)).toEqual([
      'World Vegan Day',
    ])
    expect(actions()).toEqual(['Back to today’s template “All Saints’ Day”'])
    expect(card().querySelector('.occasion-item.primary')!.textContent).toBe(
      'Back to today’s template “All Saints’ Day”',
    )
    expect(card().querySelector('.day-thumb')).toBeNull()
  })

  it('the change actions sit beside Template in use, and back to today under the default look', async () => {
    await calendarPage()
    // the header: previous, the title, next, then This month
    const bar = document.querySelector('.calendar-bar')!
    expect(
      [...bar.querySelectorAll(':scope > button, h2')].map((el) => el.className.split(' ').at(-1)),
    ).toEqual(['calendar-previous', 'calendar-heading', 'calendar-next', 'calendar-this-month'])
    // a chosen occasion: both change actions in the row of Template in use, after its name
    await fireEvent.click(screen.getByRole('button', { name: 'Previous month' }))
    await fireEvent.click(screen.getByRole('button', { name: 'Halloween' }))
    await waitFor(() => expect(occasion.current?.id).toBe('halloween'))
    const row = card().querySelector('.day-template .day-in-use')!
    expect(row.querySelector('.day-in-use-text .day-name')!.textContent).toBe('Halloween')
    expect([...row.querySelectorAll('.day-changes button')].map((b) => b.textContent)).toEqual([
      'Use the default look (no occasion)',
      'Back to today’s template “All Saints’ Day”',
    ])
    // neither is repeated in the actions under the date
    expect(card().querySelectorAll('.occasion-actions .g-change button')).toHaveLength(0)
    // the default look: back to today between its line and the date
    await fireEvent.click(
      screen.getByRole('button', { name: 'Use the default look (no occasion)' }),
    )
    await waitFor(() => expect(card().querySelector('.day-none')).not.toBeNull())
    const none = card().querySelector('.day-none')!
    const back = none.nextElementSibling!
    expect(back.matches('.day-changes')).toBe(true)
    expect(back.textContent!.trim()).toBe('Back to today’s template “All Saints’ Day”')
    expect(
      back.compareDocumentPosition(card().querySelector('.day-date')!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  it('This month moves the month and keeps the choice', async () => {
    await calendarPage()
    await fireEvent.click(screen.getByRole('button', { name: 'Previous month' }))
    await fireEvent.click(screen.getByRole('button', { name: 'Halloween' }))
    await waitFor(() => expect(occasion.current?.id).toBe('halloween'))
    await pick(document.querySelector<HTMLElement>('#calendar-year')!, '1950')
    expect(heading()).toBe('October 1950')
    await fireEvent.click(screen.getByRole('button', { name: 'This month' }))
    expect(heading()).toBe('November 2026')
    expect(location.search).toBe('?month=2026-11')
    // the choice holds
    expect(occasion.mode).toBe('chosen')
    expect(occasion.current!.id).toBe('halloween')
    expect(localStorage.getItem(CHOICE_KEY)).toBe('halloween|2026-10-31')
    expect(card().querySelector('.day-name')!.textContent).toBe('Halloween')
  })
})
