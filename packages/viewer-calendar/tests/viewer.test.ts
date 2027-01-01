// SPDX-License-Identifier: Apache-2.0
// The Calendar and contacts viewer in its frame (docs/spec/viewers.md, Calendar and contacts).
import type { EditorContext, OfficeFile, Platform } from '@gladoffice/platform'
import { flushSync } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'
import { parseIcs } from '../src/ics'
import { mountEditor } from '../src/index'
import { calendarReader } from '../src/reader'

HTMLElement.prototype.showPopover ??= () => {}
HTMLElement.prototype.hidePopover ??= () => {}

const file = (text: string, name: string): OfficeFile => ({
  id: 'f',
  name,
  bytes: new TextEncoder().encode(text),
  mimeType: 'text/calendar',
  lastModified: 1,
})

function context(opened: OfficeFile): EditorContext {
  return {
    file: opened,
    platform: {} as Platform,
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
    onOpenFailed: vi.fn(),
  }
}

let container: HTMLElement
afterEach(() => container?.remove())
const host = () => {
  container = document.createElement('div')
  document.body.append(container)
  return container
}

const ICS = [
  'BEGIN:VCALENDAR',
  'BEGIN:VEVENT',
  'DTSTART:20260105T090000Z',
  'DTEND:20260105T100000Z',
  'RRULE:FREQ=WEEKLY;COUNT=3',
  'SUMMARY:Yoga',
  'LOCATION:Hall',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n')

test('an all-day event on the first of a month opens at that month, also west of Greenwich', async () => {
  vi.stubEnv('TZ', 'America/Los_Angeles')
  try {
    const day = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20260201', 'SUMMARY:Fair']
    const text = [...day, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n')
    const root = host()
    const handle = await mountEditor(root, context(file(text, 'fair.ics')))
    ;[...root.querySelectorAll('button')].find((b) => b.textContent === 'Month')!.click()
    flushSync()
    expect(root.querySelector('.vc-month-title')!.textContent).toBe('February 2026')
    handle.dispose()
  } finally {
    vi.unstubAllEnvs()
  }
})

test('a long calendar makes one date formatter for its list, not one for each event', async () => {
  const events = Array.from({ length: 300 }, (_, i) =>
    ICS.split('\r\n')
      .slice(1, -1)
      .map((line) => (/RRULE/.test(line) ? `UID:${i}` : line)),
  )
  const long = ['BEGIN:VCALENDAR', ...events.flat(), 'END:VCALENDAR'].join('\r\n')
  let made = 0
  const DateTimeFormat = Intl.DateTimeFormat
  Intl.DateTimeFormat = class extends DateTimeFormat {
    constructor(...options: ConstructorParameters<typeof DateTimeFormat>) {
      super(...options)
      made++
    }
  } as typeof DateTimeFormat
  try {
    const root = host()
    await mountEditor(root, context(file(long, 'years.ics')))
    expect(root.querySelectorAll('[data-calendar-event]')).toHaveLength(300)
    expect(made).toBeLessThan(20)
  } finally {
    Intl.DateTimeFormat = DateTimeFormat
  }
})

test('a long calendar draws only the events near the screen, and keeps the one with the focus', async () => {
  const seen: { node: Element; tell: (near: boolean) => void }[] = []
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
      observe(node: Element) {
        seen.push({ node, tell: (isIntersecting) => this.callback([{ isIntersecting }]) })
      }
      disconnect() {}
    },
  )
  try {
    // 250 events in one day, then one the day after: three blocks
    const event = (i: number) =>
      `BEGIN:VEVENT\r\nDTSTART:${i < 250 ? '20260105T09' : '20260106T09'}0000\r\nSUMMARY:e${i}\r\nEND:VEVENT\r\n`
    const text = `BEGIN:VCALENDAR\r\n${Array.from({ length: 251 }, (_, i) => event(i)).join('')}END:VCALENDAR`
    const root = host()
    const handle = await mountEditor(root, context(file(text, 'long.ics')))
    flushSync()
    const names = () => [...root.querySelectorAll('.vc-summary')].map((e) => e.textContent)
    expect(seen).toHaveLength(3)
    expect(names()).toHaveLength(100)
    // what is not drawn keeps a height, so the scroll bar tells the truth
    expect((seen[2]!.node as HTMLElement).style.height).toBe(`${51 * 36 + 2 * 40}px`)
    seen[2]!.tell(true)
    flushSync()
    expect(names()).toHaveLength(151)
    expect(names().at(-1)).toBe('e250')
    // the day's name stands once, where the day begins
    expect(root.querySelectorAll('.vc-day h3')).toHaveLength(2)
    root.querySelector<HTMLElement>('[data-calendar-event]')!.focus()
    seen[0]!.tell(false)
    seen[2]!.tell(false)
    flushSync()
    expect(names()).toHaveLength(100)
    expect(names()[0]).toBe('e0')
    handle.dispose()
  } finally {
    vi.unstubAllGlobals()
  }
})

test('an ics opens as a list and a month view with event details', async () => {
  const root = host()
  const handle = await mountEditor(root, context(file(ICS, 'classes.ics')))
  expect(root.querySelectorAll('[data-calendar-event]')).toHaveLength(1)
  expect(root.textContent).toContain('Every week, 3 times')
  const month = [...root.querySelectorAll('button')].find((b) => b.textContent === 'Month')!
  month.click()
  flushSync()
  // January 2026: the event was over before today, so its first month shows
  expect(root.querySelector('.vc-month-title')!.textContent).toBe('January 2026')
  const chips = root.querySelectorAll<HTMLButtonElement>('[data-calendar-occurrence]')
  expect(chips).toHaveLength(3)
  chips[1]!.click()
  flushSync()
  expect(root.querySelector('[data-calendar-details]')!.textContent).toContain('Hall')
  const pressed = [...root.querySelectorAll('[data-calendar-occurrence]')].map((c) =>
    c.getAttribute('aria-pressed'),
  )
  expect(pressed).toEqual(['false', 'true', 'false'])
  expect(handle.saveFormats!().map((f) => f.id)).toEqual(['csv', 'xlsx'])
  const csv = await handle.save({ format: 'csv' })
  expect(csv.name).toBe('classes.csv')
  const xlsx = await handle.save({ format: 'xlsx' })
  expect(xlsx.name).toBe('classes.xlsx')
  expect([...xlsx.bytes.subarray(0, 2)]).toEqual([0x50, 0x4b])
  handle.dispose()
})

test('the to-dos of an ics are said to be left out, to the reader and the agent', async () => {
  const todo = ['BEGIN:VTODO', 'SUMMARY:Buy a mat', 'END:VTODO', 'END:VCALENDAR'].join('\r\n')
  const root = host()
  const ics = ICS.replace('END:VCALENDAR', todo)
  const handle = await mountEditor(root, context(file(ics, 'classes.ics')))
  expect(root.querySelectorAll('[data-calendar-event]')).toHaveLength(1)
  expect(root.textContent).toContain('To-dos in this file, which are not shown or exported: 1')
  handle.dispose()
  const info = await calendarReader(parseIcs(ics)).info()
  expect(info).toEqual({ events: 1, todosLeftOut: 1, parts: ['entries'] })
})

test('a vcf opens as a list of contacts with details', async () => {
  const root = host()
  const vcf = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    'FN:Ann',
    'TEL:1',
    'END:VCARD',
    'BEGIN:VCARD',
    'VERSION:3.0',
    'FN:Bo',
    'EMAIL:bo@example.org',
    'END:VCARD',
  ].join('\r\n')
  const handle = await mountEditor(root, context(file(vcf, 'people.vcf')))
  const items = root.querySelectorAll<HTMLButtonElement>('[data-contact-item]')
  expect(items).toHaveLength(2)
  items[1]!.click()
  flushSync()
  expect(root.querySelector('[data-contact-details]')!.textContent).toContain('bo@example.org')
  handle.dispose()
})

test('a file that is neither reports the failure', async () => {
  const ctx = context(file('hello', 'x.ics'))
  await expect(mountEditor(host(), ctx)).rejects.toThrow()
  expect(ctx.onOpenFailed).toHaveBeenCalledWith(
    'This file is not a calendar or contacts file that can be read',
    // not a browser limit (platform EditorContext.onOpenFailed)
    false,
  )
})

test('the list shows the details of the event clicked; Month and back to List', async () => {
  const two = ICS.replace(
    'END:VCALENDAR',
    [
      'BEGIN:VEVENT',
      'DTSTART:20260301T120000Z',
      'DTEND:20260301T130000Z',
      'SUMMARY:Lunch',
      'LOCATION:Canteen',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n'),
  )
  const root = host()
  const handle = await mountEditor(root, context(file(two, 'two.ics')))
  const button = (label: string) =>
    [...root.querySelectorAll('button')].find((b) => b.textContent === label)!
  const events = () => [...root.querySelectorAll<HTMLButtonElement>('[data-calendar-event]')]
  expect(events().map((e) => e.querySelector('.vc-summary')!.textContent)).toEqual([
    'Yoga',
    'Lunch',
  ])
  events()[1]!.click()
  flushSync()
  expect(events()[1]!.getAttribute('aria-pressed')).toBe('true')
  expect(events()[0]!.getAttribute('aria-pressed')).toBe('false')
  expect(root.querySelector('[data-calendar-details]')!.textContent).toContain('Canteen')
  button('Month').click()
  flushSync()
  expect(button('Month').getAttribute('aria-pressed')).toBe('true')
  expect(root.querySelectorAll('[data-calendar-event]')).toHaveLength(0)
  button('List').click()
  flushSync()
  expect(button('List').getAttribute('aria-pressed')).toBe('true')
  expect(events()).toHaveLength(2)
  handle.dispose()
})

test('Previous and Next month move the month shown and its events', async () => {
  const root = host()
  const handle = await mountEditor(root, context(file(ICS, 'classes.ics')))
  ;[...root.querySelectorAll('button')].find((b) => b.textContent === 'Month')!.click()
  flushSync()
  const title = () => root.querySelector('.vc-month-title')!.textContent
  const chips = () => root.querySelectorAll('[data-calendar-occurrence]').length
  const arrow = (label: string) =>
    root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!
  expect(title()).toBe('January 2026')
  expect(chips()).toBe(3)
  arrow('Next month').click()
  flushSync()
  expect(title()).toBe('February 2026')
  expect(chips()).toBe(0)
  arrow('Previous month').click()
  arrow('Previous month').click()
  flushSync()
  expect(title()).toBe('December 2025')
  // a year boundary: the weekly event starts in January
  expect(chips()).toBe(0)
  arrow('Next month').click()
  flushSync()
  expect(title()).toBe('January 2026')
  expect(chips()).toBe(3)
  handle.dispose()
})

test('a calendar that never ends and holds no event reports the failure', async () => {
  const ctx = context(file('BEGIN:VCALENDAR\nthis is not', 'bad.ics'))
  await expect(mountEditor(host(), ctx)).rejects.toThrow()
  expect(ctx.onOpenFailed).toHaveBeenCalledWith(
    'This file is not a calendar or contacts file that can be read',
    false,
  )
  // a well-formed calendar with no events opens empty
  const empty = context(file('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n', 'empty.ics'))
  const handle = await mountEditor(host(), empty)
  expect(empty.onOpenFailed).not.toHaveBeenCalled()
  handle.dispose()
})
