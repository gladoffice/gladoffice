// SPDX-License-Identifier: Apache-2.0
// The Calendar and contacts viewer's reader for the agent (docs/spec/viewers.md, AI).
import { expect, test } from 'vitest'
import { parseIcs } from '../src/ics'
import { calendarReader } from '../src/reader'
import { parseVcf } from '../src/vcard'

const ics = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'BEGIN:VEVENT',
  'UID:1',
  'DTSTART:20261110T090000Z',
  'DTEND:20261110T100000Z',
  'SUMMARY:Planning',
  'LOCATION:Room 4',
  'RRULE:FREQ=WEEKLY;COUNT=4',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:2',
  'DTSTART;VALUE=DATE:20261224',
  'DTEND;VALUE=DATE:20261225',
  'SUMMARY:Holiday',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n')

const vcf = [
  'BEGIN:VCARD',
  'VERSION:3.0',
  'FN:Ann Lee',
  'ORG:Example Ltd',
  'EMAIL;TYPE=work:ann@example.com',
  'TEL;TYPE=cell:+1 555 0100',
  'PHOTO:data:image/png;base64,iVBORw0KGgo=',
  'END:VCARD',
].join('\r\n')

test('the reader describes the file and reads each part', async () => {
  const events = calendarReader({ events: parseIcs(ics).events })
  expect(await events.info()).toEqual({ events: 2, parts: ['entries'] })
  const { data } = await events.read({ part: 'entries', limit: 20_000 })
  expect(data).toEqual([
    {
      summary: 'Planning',
      start: '2026-11-10T09:00:00.000Z',
      end: '2026-11-10T10:00:00.000Z',
      location: 'Room 4',
      repeats: { every: 1, unit: 'week', count: 4 },
    },
    expect.objectContaining({ summary: 'Holiday', allDay: true }),
  ])

  const contacts = calendarReader({ contacts: parseVcf(vcf) })
  expect(await contacts.info()).toEqual({ contacts: 1, parts: ['entries'] })
  const people = (await contacts.read({ limit: 20_000 })).data as Record<string, unknown>[]
  expect(people[0]).toMatchObject({
    name: 'Ann Lee',
    org: 'Example Ltd',
    emails: [{ value: 'ann@example.com', types: ['work'] }],
    photo: true,
  })
  expect(JSON.stringify(people)).not.toContain('base64')
  await expect(contacts.read({ part: 'events', limit: 20_000 })).rejects.toThrow(/entries/)
})

test('a time without a zone says no Z', async () => {
  const text = ics.replace('DTSTART:20261110T090000Z', 'DTSTART:20261110T090000')
  const { data } = await calendarReader({ events: parseIcs(text).events }).read({ limit: 20_000 })
  expect((data as { start: string }[])[0]!.start).toBe('2026-11-10T09:00:00')
})
