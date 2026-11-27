// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The visitor's occasion choice and its menu (docs/spec/styles-site.md, Today's style, The
// visitor's choice and The occasion menu).
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import OccasionMenu from '../src/components/OccasionMenu.svelte'
import en from '../src/i18n/en'
import { Occasion, occasion, readSheet } from '../src/lib/occasion.svelte'
import { occasionStrings } from '../src/lib/strings'
import { CHOICE_KEY, themeSheet } from '../src/lib/today.mjs'

const set = (hex: string) =>
  Object.fromEntries(
    ['ground', 'surface', 'text', 'muted', 'primary', 'accent', 'accent2', 'line'].map((r) => [
      r,
      hex,
    ]),
  )
/** an occasion's sheet as the build writes it */
const sheet = (id: string, names: Record<string, string>, style?: string) =>
  themeSheet({
    theme: {
      light: set('#ffffff'),
      dark: set('#000000'),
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
    names,
    ...(style ? { style, styleNames: { en: 'Adire', zh: '阿迪雷' } } : {}),
  })

const SHEETS: Record<string, string> = {
  'all-saints-day': sheet('all-saints-day', { en: 'All Saints’ Day', zh: '诸圣节' }, 'adire'),
  halloween: sheet('halloween', { en: 'Halloween', zh: '万圣节' }),
}
SHEETS['1101'] = SHEETS['all-saints-day']!

describe('the sheet', () => {
  it("the sheet's text gives the occasion's id, template and name in the page language", () => {
    const css = SHEETS['all-saints-day']!
    expect(readSheet(css, 'zh')).toEqual({
      id: 'all-saints-day',
      template: 'website-all-saints-day',
      name: '诸圣节',
      style: 'adire',
      styleName: '阿迪雷',
    })
    // a language the sheet lacks: English; zh-TW is not zh
    expect(readSheet(css, 'fr')!.name).toBe('All Saints’ Day')
    expect(readSheet(css, 'zh-TW')!.name).toBe('All Saints’ Day')
    expect(readSheet(SHEETS.halloween!, 'en')!.style).toBe('')
    expect(readSheet('body{}', 'en')).toBeNull()
  })
})

/** a page as the head script leaves it, and its occasion state (`shared`: the page's one) */
async function page(pick: Record<string, unknown>, search = '', shared = false) {
  history.replaceState(null, '', `/styles/${search}`)
  document.head.innerHTML = ''
  document.documentElement.removeAttribute('data-today')
  ;(window as unknown as { gladofficeToday: unknown }).gladofficeToday = {
    b: '/styles/t/abc/',
    chosen: false,
    date: '',
    today: '1101',
    day: '2026-11-01',
    ...pick,
  }
  if (pick.key) {
    const link = document.createElement('link')
    link.id = 'today-theme'
    document.head.append(link)
    document.documentElement.setAttribute('data-today', String(pick.key))
  }
  const o = shared ? occasion : new Occasion()
  await o.init('en')
  return o
}

beforeEach(() => {
  localStorage.clear()
  document.head.innerHTML = ''
  document.documentElement.removeAttribute('data-today')
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const key = /\/([a-z0-9-]+)\.css$/.exec(url)?.[1] ?? ''
      return SHEETS[key]
        ? new Response(SHEETS[key], { status: 200 })
        : new Response('', { status: 404 })
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('the choice', () => {
  it('reads what the head picked: today, chosen, the default look', async () => {
    const today = await page({ key: '1101' })
    expect(today.mode).toBe('today')
    expect(today.current!.name).toBe('All Saints’ Day')
    expect(document.documentElement.getAttribute('data-today')).toBe('all-saints-day')
    const chosen = await page({ key: 'halloween', chosen: true, date: '2026-10-31' })
    expect(chosen.mode).toBe('chosen')
    expect(chosen.current!.id).toBe('halloween')
    expect(chosen.date).toBe('2026-10-31')
    expect(chosen.today!.id).toBe('all-saints-day')
    const none = await page({ key: '' })
    expect(none.mode).toBe('none')
    expect(none.current).toBeNull()
    // an unknown occasion: the default look
    const unknown = await page({ key: 'no-such-day', chosen: true })
    expect(unknown.current).toBeNull()
    expect(document.documentElement.hasAttribute('data-today')).toBe(false)
    expect(document.getElementById('today-theme')).toBeNull()
  })

  it('choosing an occasion stores it with its day and takes it out of the address', async () => {
    const o = await page({ key: 'christmas', chosen: true }, '?occasion=christmas&month=2026-12')
    await o.choose('halloween', '2026-10-31')
    expect(localStorage.getItem(CHOICE_KEY)).toBe('halloween|2026-10-31')
    expect(location.search).toBe('?month=2026-12')
    expect(o.mode).toBe('chosen')
    expect(o.current!.name).toBe('Halloween')
    // the new sheet is added; the page switches once it has loaded
    const link = [...document.head.querySelectorAll('link')].at(-1)!
    expect(link.getAttribute('href')).toBe('/styles/t/abc/halloween.css')
    link.dispatchEvent(new Event('load'))
    expect(document.documentElement.getAttribute('data-today')).toBe('halloween')
    expect(document.querySelectorAll('#today-theme')).toHaveLength(1)
  })

  it("choosing today's own occasion is back to today: nothing stored, no way back offered", async () => {
    localStorage.setItem(CHOICE_KEY, 'halloween|2026-10-31')
    const o = await page({ key: 'halloween', chosen: true, date: '2026-10-31' })
    await o.choose('all-saints-day', '2026-11-01')
    expect(localStorage.getItem(CHOICE_KEY)).toBeNull()
    expect(o.mode).toBe('today')
    expect(o.date).toBe('')
    expect(o.current!.id).toBe('all-saints-day')
    // a stored choice of today's own occasion reads as today's template
    const stored = await page({ key: 'all-saints-day', chosen: true, date: '2026-11-01' })
    expect(stored.mode).toBe('today')
  })

  it('back to today clears the stored choice, and the default look stores none', async () => {
    localStorage.setItem(CHOICE_KEY, 'halloween|2026-10-31')
    const o = await page({ key: 'halloween', chosen: true, date: '2026-10-31' })
    o.useNone()
    expect(localStorage.getItem(CHOICE_KEY)).toBe('none')
    expect(o.mode).toBe('none')
    expect(document.documentElement.hasAttribute('data-today')).toBe(false)
    expect(document.getElementById('today-theme')).toBeNull()
    o.backToToday()
    expect(localStorage.getItem(CHOICE_KEY)).toBeNull()
    expect(o.mode).toBe('today')
    expect(o.current!.id).toBe('all-saints-day')
  })
})

const LINKS = {
  preview: '/?lang=en#/templates/__ID__',
  use: '/new?template=__ID__&lang=en',
  style: '/styles/__ID__',
  calendar: '/styles/calendar',
  calendarPage: '/styles/calendar',
}

/** the status's menu over the page's occasion state (today's, All Saints' Day) */
async function menu() {
  await page({ key: '1101' }, '', true)
  render(OccasionMenu, { lang: 'en', strings: occasionStrings(en), links: LINKS })
  await waitFor(() => expect(occasion.ready).toBe(true))
  return screen.getByRole('link', { name: /Occasion templates — open the calendar$/ })
}
const itemNames = () =>
  screen
    .getAllByRole('menuitem', { hidden: true })
    .map((el) => el.getAttribute('aria-label') ?? el.textContent!.trim())

describe('the menu', () => {
  it('the menu offers the items that apply in each state', async () => {
    await menu()
    expect(screen.getAllByText('Using today’s template “All Saints’ Day”')).toHaveLength(2)
    // the menu's calendar item carries the calendar icon
    expect(
      screen.getByRole('menuitem', { name: /^Calendar/, hidden: true }).querySelector('svg'),
    ).not.toBeNull()
    expect(itemNames()).toEqual([
      'Use the default look (no occasion)',
      'Calendar: choose another occasion’s template',
      'Preview the “All Saints’ Day” website template in GladOffice (opens in a new tab)',
      'Use the “All Saints’ Day” website template in GladOffice (opens in a new tab)',
      'Style of this template: Adire',
    ])
    const items = screen.getAllByRole('menuitem', { hidden: true })
    expect(items[3]!.getAttribute('href')).toBe('/new?template=website-all-saints-day&lang=en')
    expect(items[3]!.getAttribute('target')).toBe('_blank')
    expect(items[3]!.getAttribute('rel')).toBe('noopener noreferrer')
    expect(items[4]!.getAttribute('href')).toBe('/styles/adire')

    await occasion.choose('halloween', '2026-10-31')
    await waitFor(() =>
      expect(screen.getAllByText('Using the “Halloween” template')).toHaveLength(2),
    )
    expect(itemNames().slice(0, 3)).toEqual([
      'Use the default look (no occasion)',
      'Back to today’s template “All Saints’ Day”',
      'Calendar: choose another occasion’s template',
    ])
    // a template without a style page: no style link
    expect(itemNames().some((t) => t.startsWith('Style of'))).toBe(false)

    // the default look: no status beside the gear, no template to open
    occasion.useNone()
    await waitFor(() => expect(document.querySelector('.occasion-status')).toBeNull())
    expect(itemNames()).toEqual([
      'Back to today’s template “All Saints’ Day”',
      'Calendar: choose another occasion’s template',
    ])
    occasion.backToToday()
  })

  it('the status and the calendar icon are one link to the calendar, named for it', async () => {
    const link = await menu()
    expect(link.getAttribute('href')).toBe('/styles/calendar')
    expect(link.getAttribute('title')).toBe('Occasion templates — open the calendar')
    // its name starts with what it shows: the status, then what it does
    expect(link.textContent!.replace(/\s+/g, ' ').trim()).toMatch(
      /^Using today’s template “All Saints’ Day” .*Occasion templates — open the calendar$/,
    )
    expect(link.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true')
    // a click is the link's own: it does not open the menu
    await fireEvent.click(link, { detail: 1 })
    expect(link.getAttribute('aria-expanded')).toBe('false')
    // the default look: the icon alone
    occasion.useNone()
    await waitFor(() => expect(document.querySelector('.occasion-status')).toBeNull())
    expect(link.textContent!.trim()).toBe('Occasion templates — open the calendar')
    expect(link.classList.contains('icon-only')).toBe(true)
    occasion.backToToday()
  })

  it('the menu opens on keyboard focus and the arrow keys, Home and End move between its items, Escape closes it', async () => {
    const link = await menu()
    expect(link.getAttribute('aria-haspopup')).toBe('menu')
    expect(link.getAttribute('aria-expanded')).toBe('false')
    // keyboard focus (focus-visible) opens it; ArrowDown moves into it
    link.matches = ((sel: string) => sel === ':focus-visible') as unknown as typeof link.matches
    link.focus()
    await waitFor(() => expect(link.getAttribute('aria-expanded')).toBe('true'))
    await fireEvent.keyDown(link, { key: 'ArrowDown' })
    const items = screen.getAllByRole('menuitem')
    await waitFor(() => expect(document.activeElement).toBe(items[0]))
    await fireEvent.keyDown(items[0]!, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items[1])
    await fireEvent.keyDown(items[1]!, { key: 'End' })
    expect(document.activeElement).toBe(items.at(-1))
    await fireEvent.keyDown(items.at(-1)!, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items[0])
    await fireEvent.keyDown(items[0]!, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(items.at(-1))
    await fireEvent.keyDown(items.at(-1)!, { key: 'Home' })
    expect(document.activeElement).toBe(items[0])
    // Escape closes it, the focus back on the link without reopening it
    await fireEvent.keyDown(items[0]!, { key: 'Escape' })
    expect(link.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(link)
    // ArrowUp on the link opens on the last item; a click outside closes
    await fireEvent.keyDown(link, { key: 'ArrowUp' })
    await waitFor(() => expect(document.activeElement).toBe(screen.getAllByRole('menuitem').at(-1)))
    await fireEvent.pointerDown(document.body)
    expect(link.getAttribute('aria-expanded')).toBe('false')
    // an item used closes the menu and does its work
    await fireEvent.keyDown(link, { key: 'ArrowDown' })
    await waitFor(() => expect(link.getAttribute('aria-expanded')).toBe('true'))
    await fireEvent.click(
      screen.getByRole('menuitem', { name: 'Use the default look (no occasion)' }),
    )
    expect(link.getAttribute('aria-expanded')).toBe('false')
    expect(localStorage.getItem(CHOICE_KEY)).toBe('none')
  })
})
