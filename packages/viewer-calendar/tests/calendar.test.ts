// SPDX-License-Identifier: Apache-2.0
// The Calendar and contacts viewer (docs/spec/viewers.md, Calendar and contacts).
import { unzipSync } from 'fflate'
import type { Platform } from '@gladoffice/platform'
import { expect, test, vi } from 'vitest'
import { mountEditor } from '../src/index'
import { expand, parseIcs } from '../src/ics'
import { parseVcf } from '../src/vcard'
import { contactRows, eventRows, writeCsv } from '../src/table'
import { writeXlsx } from '../src/xlsx'
import { en } from '../src/locales/en'
import { describeRule } from '../src/rule-text'

const ics = (lines: string[]) =>
  ['BEGIN:VCALENDAR', 'VERSION:2.0', ...lines, 'END:VCALENDAR'].join('\r\n')

test('folded lines and escaped text parse', () => {
  const { events } = parseIcs(
    ics([
      'BEGIN:VEVENT',
      'UID:1',
      'DTSTART:20261110T090000Z',
      'DTEND:20261110T100000Z',
      'SUMMARY:Planning\\, budget\\; and \\\\ more',
      'DESCRIPTION:First line\\nSecond line that is folded acr',
      ' oss two lines',
      'LOCATION:Room 4',
      'END:VEVENT',
    ]),
  )
  expect(events).toHaveLength(1)
  expect(events[0]!.summary).toBe('Planning, budget; and \\ more')
  expect(events[0]!.description).toBe('First line\nSecond line that is folded across two lines')
  expect(events[0]!.location).toBe('Room 4')
  expect(events[0]!.start.toISOString()).toBe('2026-11-10T09:00:00.000Z')
  expect(events[0]!.end.toISOString()).toBe('2026-11-10T10:00:00.000Z')
})

test('a time zone gives the right instant', () => {
  const { events } = parseIcs(
    ics([
      'BEGIN:VEVENT',
      'DTSTART;TZID=America/New_York:20260705T090000',
      'DURATION:PT90M',
      'SUMMARY:Summer',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'DTSTART;TZID=America/New_York:20261205T090000',
      'SUMMARY:Winter',
      'END:VEVENT',
    ]),
  )
  expect(events[0]!.start.toISOString()).toBe('2026-07-05T13:00:00.000Z')
  expect(events[0]!.end.toISOString()).toBe('2026-07-05T14:30:00.000Z')
  expect(events[1]!.start.toISOString()).toBe('2026-12-05T14:00:00.000Z')
})

test('a weekly rule expands inside the visible month', () => {
  const { events } = parseIcs(
    ics([
      'BEGIN:VEVENT',
      'DTSTART;TZID=Europe/Berlin:20260907T100000',
      'DTEND;TZID=Europe/Berlin:20260907T110000',
      'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=20261231T235959Z',
      'EXDATE;TZID=Europe/Berlin:20261104T100000',
      'SUMMARY:Stand-up',
      'END:VEVENT',
    ]),
  )
  const november = expand(events, new Date(Date.UTC(2026, 10, 1)), new Date(Date.UTC(2026, 11, 1)))
  // every other week from 7 September (Mon 2 Nov, Wed 4 Nov skipped, 16 and 18, 30 Nov)
  expect(november.map((o) => o.start.toISOString())).toEqual([
    '2026-11-02T09:00:00.000Z',
    '2026-11-16T09:00:00.000Z',
    '2026-11-18T09:00:00.000Z',
    '2026-11-30T09:00:00.000Z',
  ])
  expect(november[0]!.end.toISOString()).toBe('2026-11-02T10:00:00.000Z')
  expect(describeRule(events[0]!.rule!, en, 'en')).toBe(
    'Every 2 weeks on Monday and Wednesday, until Thursday, December 31, 2026',
  )
})

test('monthly and yearly rules with a count expand', () => {
  const { events } = parseIcs(
    ics([
      'BEGIN:VEVENT',
      'DTSTART:20260113T170000Z',
      'RRULE:FREQ=MONTHLY;BYDAY=-1FR;COUNT=3',
      'SUMMARY:Last Friday',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'DTSTART;VALUE=DATE:20240229',
      'RRULE:FREQ=YEARLY',
      'SUMMARY:Leap day',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'DTSTART:20261130T080000Z',
      'RRULE:FREQ=DAILY;INTERVAL=3;COUNT=3',
      'SUMMARY:Daily',
      'END:VEVENT',
    ]),
  )
  const year = expand(events, new Date(Date.UTC(2026, 0, 1)), new Date(Date.UTC(2029, 0, 1)))
  expect(
    year.filter((o) => o.event.summary === 'Last Friday').map((o) => o.start.toISOString()),
  ).toEqual(['2026-01-30T17:00:00.000Z', '2026-02-27T17:00:00.000Z', '2026-03-27T17:00:00.000Z'])
  expect(year.filter((o) => o.event.summary === 'Leap day')).toHaveLength(1)
  expect(year.filter((o) => o.event.summary === 'Daily').map((o) => o.start.toISOString())).toEqual(
    ['2026-11-30T08:00:00.000Z', '2026-12-03T08:00:00.000Z', '2026-12-06T08:00:00.000Z'],
  )
})

test('an all-day event has no time', () => {
  const { events } = parseIcs(
    ics([
      'BEGIN:VEVENT',
      'DTSTART;VALUE=DATE:20261224',
      'DTEND;VALUE=DATE:20261227',
      'SUMMARY:Holidays',
      'END:VEVENT',
    ]),
  )
  const event = events[0]!
  expect(event.allDay).toBe(true)
  const [row] = eventRows(events, en, 'en').slice(1)
  expect(row).toEqual(['Holidays', '2026-12-24', '2026-12-26', 'Yes', '', '', ''])
})

test('a vCard 3.0 and 4.0 give names, phones and emails', () => {
  const contacts = parseVcf(
    [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'N:Lee;Ann;;Dr.;',
      'FN:Dr. Ann Lee',
      'ORG:Acme\\, Inc.;Research',
      'TITLE:Chemist',
      'TEL;TYPE=WORK,VOICE:+1 555 0100',
      'TEL;TYPE=CELL:+1 555 0101',
      'EMAIL;TYPE=INTERNET:ann@example.com',
      'ADR;TYPE=WORK:;;1 Main St;Springfield;IL;62701;USA',
      'PHOTO;ENCODING=b;TYPE=PNG:iVBORw0K',
      'END:VCARD',
      'BEGIN:VCARD',
      'VERSION:4.0',
      'FN:Bo Stone',
      'TEL;VALUE=uri;TYPE="voice,home":tel:+44-20-7946-0000',
      'EMAIL;PREF=1:bo@example.org',
      'item1.EMAIL:bo.work@example.org',
      'PHOTO:https://example.com/bo.jpg',
      'END:VCARD',
      'BEGIN:VCARD',
      'VERSION:2.1',
      'N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:M=C3=BCller;J=C3=BCrgen',
      'TEL;HOME:0301234',
      'NOTE;ENCODING=QUOTED-PRINTABLE:Line one=0D=0A=',
      'Line two',
      'END:VCARD',
    ].join('\r\n'),
  )
  expect(contacts).toHaveLength(3)
  const [ann, bo, jurgen] = contacts as [
    (typeof contacts)[0],
    (typeof contacts)[0],
    (typeof contacts)[0],
  ]
  expect(ann.name).toBe('Dr. Ann Lee')
  expect(ann.org).toBe('Acme, Inc., Research')
  expect(ann.title).toBe('Chemist')
  expect(ann.phones).toEqual([
    { value: '+1 555 0100', types: ['work', 'voice'] },
    { value: '+1 555 0101', types: ['cell'] },
  ])
  expect(ann.emails.map((e) => e.value)).toEqual(['ann@example.com'])
  expect(ann.addresses[0]!.value).toBe('1 Main St, Springfield, IL, 62701, USA')
  expect(ann.photo).toBe('data:image/png;base64,iVBORw0K')
  expect(bo.name).toBe('Bo Stone')
  expect(bo.phones).toEqual([{ value: '+44-20-7946-0000', types: ['voice', 'home'] }])
  expect(bo.emails.map((e) => e.value)).toEqual(['bo@example.org', 'bo.work@example.org'])
  // a photo on another site is never fetched
  expect(bo.photo).toBeUndefined()
  expect(jurgen.name).toBe('Jürgen Müller')
  expect(jurgen.phones[0]).toEqual({ value: '0301234', types: ['home'] })
  expect(jurgen.note).toBe('Line one\r\nLine two')
})

test('events save as CSV with one row each', () => {
  const { events } = parseIcs(
    ics([
      'BEGIN:VEVENT',
      'DTSTART:20261110T090000Z',
      'DTEND:20261110T100000Z',
      'SUMMARY:Review "Q4"',
      'DESCRIPTION:Bring numbers\\, charts',
      'RRULE:FREQ=DAILY;COUNT=5',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'DTSTART;VALUE=DATE:20261111',
      'SUMMARY:Day off',
      'END:VEVENT',
    ]),
  )
  const csv = new TextDecoder('utf-8', { ignoreBOM: true }).decode(
    writeCsv(eventRows(events, en, 'en', 'UTC')),
  )
  expect(csv.charCodeAt(0)).toBe(0xfeff)
  expect(csv.slice(1).split('\r\n')).toEqual([
    'Title,Start,End,All day,Location,Description,Repeats',
    '"Review ""Q4""",2026-11-10 09:00,2026-11-10 10:00,No,,"Bring numbers, charts","Every day, 5 times"',
    'Day off,2026-11-11,2026-11-11,Yes,,,',
    '',
  ])
})

test('a value a spreadsheet would run as a formula is written as text in the CSV, and a phone number stays', () => {
  const { events } = parseIcs(
    ics([
      'BEGIN:VEVENT',
      'DTSTART;VALUE=DATE:20261111',
      'SUMMARY:=HYPERLINK("https://evil.example","Open")',
      'LOCATION:@SUM(1+1)',
      'DESCRIPTION:+cmd|calc',
      'END:VEVENT',
    ]),
  )
  const events_ = new TextDecoder().decode(writeCsv(eventRows(events, en, 'en', 'UTC')))
  const row = events_.split('\r\n')[1]!
  expect(row).toContain(`"'=HYPERLINK(""https://evil.example"",""Open"")"`)
  expect(row).toContain(`"'@SUM(1+1)"`)
  expect(row).toContain(`"'+cmd|calc"`)
  const contacts = parseVcf(
    ['BEGIN:VCARD', 'VERSION:3.0', 'FN:-cmd|calc', 'TEL:+1 555 0100', 'END:VCARD'].join('\r\n'),
  )
  const cells = new TextDecoder().decode(writeCsv(contactRows(contacts, en))).split('\r\n')[1]!
  expect(cells).toContain(`"'-cmd|calc"`)
  // a phone number is not a formula: no quote prefix
  expect(cells).toContain(',+1 555 0100,')
  // the readers trim a leading tab or CR; the writer guards them all the same
  expect(new TextDecoder().decode(writeCsv([['\t=1', '\r=1']]))).toBe(`"'\t=1","'\r=1"\r\n`)
})

test('a value starting with + or - stays as it is in the CSV only when the rest is digits, spaces, dashes, dots and parentheses', () => {
  const csv = (value: string) => new TextDecoder().decode(writeCsv([[value]])).slice(0, -2)
  for (const value of ['-2', '-0.5', '+1 555 0100', '+44 (20) 7946-0018', '-(555) 0100'])
    expect(csv(value), value).toBe(value)
  for (const value of ['-2+3', '+1*2', '-1/2', '-2^3', '+1 555 0100 x', '-1,5'])
    expect(csv(value), value).toBe(`"'${value}"`)
})

/** a written XLSX read back: the rows of its first sheet */
function readXlsx(bytes: Uint8Array): string[][] {
  const files = unzipSync(bytes)
  for (const part of [
    '[Content_Types].xml',
    '_rels/.rels',
    'xl/workbook.xml',
    'xl/_rels/workbook.xml.rels',
  ])
    expect(files[part], part).toBeDefined()
  const xml = new TextDecoder().decode(files['xl/worksheets/sheet1.xml'])
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  expect(doc.querySelector('parsererror')).toBeNull()
  return [...doc.getElementsByTagName('row')].map((row) =>
    [...row.getElementsByTagName('c')].map(
      (c) => c.getElementsByTagName('t')[0]?.textContent ?? '',
    ),
  )
}

test('contacts save as an XLSX that opens with the same rows', () => {
  const contacts = parseVcf(
    [
      'BEGIN:VCARD',
      'VERSION:4.0',
      'FN:Ann <Lee> & Co',
      'TEL:+1 555 0100',
      'EMAIL:ann@example.com',
      'NOTE:Two\\nlines',
      'END:VCARD',
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Bo',
      'END:VCARD',
    ].join('\r\n'),
  )
  const rows = contactRows(contacts, en)
  expect(rows).toHaveLength(3)
  expect(readXlsx(writeXlsx(rows, 'Contacts'))).toEqual(rows)
})

test('XLSX holds 200,000 rows, past the argument limit of a spread', () => {
  const rows = [['Name'], ...Array.from({ length: 200_000 }, (_, i) => [`Person ${i}`])]
  expect(writeXlsx(rows, 'Contacts').length).toBeGreaterThan(0)
})

test('Save As XLSX in the viewer writes the contacts it shows, in a sheet named Contacts', async () => {
  HTMLElement.prototype.showPopover ??= () => {}
  HTMLElement.prototype.hidePopover ??= () => {}
  const vcf = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    'FN:Ann',
    'TEL:+1 555 0100',
    'END:VCARD',
    'BEGIN:VCARD',
    'VERSION:3.0',
    'FN:Bo',
    'EMAIL:bo@example.org',
    'END:VCARD',
  ].join('\r\n')
  const root = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(root, {
    file: {
      id: 'f',
      name: 'people.vcf',
      bytes: new TextEncoder().encode(vcf),
      mimeType: 'text/vcard',
      lastModified: 1,
    },
    platform: {} as Platform,
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
    onOpenFailed: vi.fn(),
  })
  const saved = await handle.save({ format: 'xlsx' })
  expect(saved.name).toBe('people.xlsx')
  expect(readXlsx(saved.bytes)).toEqual(contactRows(parseVcf(vcf), en))
  expect(
    readXlsx(saved.bytes)
      .slice(1)
      .map((row) => row[0]),
  ).toEqual(['Ann', 'Bo'])
  const workbook = new TextDecoder().decode(unzipSync(saved.bytes)['xl/workbook.xml'])
  expect(workbook).toContain('name="Contacts"')
  handle.dispose()
  root.remove()
})
