// SPDX-License-Identifier: Apache-2.0
// The Calendar and contacts viewer in its frame (docs/spec/viewers.md, Calendar and contacts).
import type { EditorContext, OfficeFile, Platform } from '@gladoffice/platform'
import { flushSync } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'
import { mountEditor } from '../src/index'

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
  expect(handle.saveFormats!().map((f) => f.id)).toEqual(['csv', 'xlsx'])
  const csv = await handle.save({ format: 'csv' })
  expect(csv.name).toBe('classes.csv')
  const xlsx = await handle.save({ format: 'xlsx' })
  expect(xlsx.name).toBe('classes.xlsx')
  expect([...xlsx.bytes.subarray(0, 2)]).toEqual([0x50, 0x4b])
  handle.dispose()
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
