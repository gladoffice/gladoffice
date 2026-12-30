// SPDX-License-Identifier: Apache-2.0
// The Calendar and contacts viewer (docs/spec/viewers.md, Calendar and contacts).
import { strFromU8, unzipSync } from 'fflate'
import type { Platform } from '@gladoffice/platform'
import { expect, test, vi } from 'vitest'
import { mountEditor } from '../src/index'
import { expand, parseIcs } from '../src/ics'
import { fileText } from '../src/lines'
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

test('a Windows time zone name keeps daylight saving time', () => {
  // as Outlook writes it: a Windows zone name, its VTIMEZONE alongside
  const { events } = parseIcs(
    ics([
      'BEGIN:VTIMEZONE',
      'TZID:W. Europe Standard Time',
      'BEGIN:STANDARD',
      'DTSTART:16010101T030000',
      'TZOFFSETFROM:+0200',
      'TZOFFSETTO:+0100',
      'END:STANDARD',
      'BEGIN:DAYLIGHT',
      'DTSTART:16010101T020000',
      'TZOFFSETFROM:+0100',
      'TZOFFSETTO:+0200',
      'END:DAYLIGHT',
      'END:VTIMEZONE',
      'BEGIN:VEVENT',
      'DTSTART;TZID=W. Europe Standard Time:20260705T090000',
      'DTEND;TZID=W. Europe Standard Time:20260705T100000',
      'SUMMARY:Summer',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'DTSTART;TZID=W. Europe Standard Time:20261205T090000',
      'SUMMARY:Winter',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'DTSTART;TZID=Pacific Standard Time:20260705T090000',
      'SUMMARY:Pacific',
      'END:VEVENT',
    ]),
  )
  expect(events.map((e) => e.start.toISOString())).toEqual([
    '2026-07-05T07:00:00.000Z',
    '2026-12-05T08:00:00.000Z',
    '2026-07-05T16:00:00.000Z',
  ])
  expect(events[0]!.end.toISOString()).toBe('2026-07-05T08:00:00.000Z')
})

test("a file's own time zone keeps daylight saving time", () => {
  const part = (name: string, start: string, to: string, month: number) => [
    `BEGIN:${name}`,
    `DTSTART:${start}`,
    `TZOFFSETTO:${to}`,
    `RRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=${month}`,
    `END:${name}`,
  ]
  const event = (start: string) => [
    'BEGIN:VEVENT',
    `DTSTART;TZID=Customized Time Zone:${start}`,
    'END:VEVENT',
  ]
  const { events } = parseIcs(
    ics([
      'BEGIN:VTIMEZONE',
      'TZID:Customized Time Zone',
      ...part('STANDARD', '16010101T030000', '+0100', 10),
      ...part('DAYLIGHT', '16010101T020000', '+0200', 3),
      'END:VTIMEZONE',
      ...event('20260715T100000'),
      ...event('20261224T100000'),
      // the last Sundays of March and October 2026 are the 29th and the 25th
      ...event('20260329T010000'),
      ...event('20260329T030000'),
      ...event('20261025T040000'),
    ]),
  )
  expect(events.map((e) => e.start.toISOString().slice(0, 16))).toEqual([
    '2026-07-15T08:00',
    '2026-12-24T09:00',
    '2026-03-29T00:00',
    '2026-03-29T01:00',
    '2026-10-25T03:00',
  ])
})

test('a daily rule counts its month days from the end too, and a month named twice is one', () => {
  const starts = (rule: string) => {
    const { events } = parseIcs(
      ics(['BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20260131', `RRULE:${rule}`, 'END:VEVENT']),
    )
    const range = [new Date(Date.UTC(2026, 0, 1)), new Date(Date.UTC(2026, 4, 1))] as const
    return expand(events, ...range).map((o) => o.start.toISOString().slice(5, 10))
  }
  expect(starts('FREQ=DAILY;BYMONTHDAY=-1')).toEqual(['01-31', '02-28', '03-31', '04-30'])
  expect(starts('FREQ=YEARLY;BYMONTH=3,3')).toEqual(['03-31'])
})

test('an unordered BYMONTH keeps every occurrence', () => {
  const { events } = parseIcs(
    ics([
      'BEGIN:VEVENT',
      'DTSTART;VALUE=DATE:20260105',
      'RRULE:FREQ=YEARLY;BYMONTH=12,1',
      'SUMMARY:Twice a year',
      'END:VEVENT',
    ]),
  )
  const shown = expand(events, new Date(Date.UTC(2026, 0, 1)), new Date(Date.UTC(2027, 5, 1)))
  expect(shown.map((o) => o.start.toISOString().slice(0, 10))).toEqual([
    '2026-01-05',
    '2026-12-05',
    '2027-01-05',
  ])
})

test('a rule with BYSETPOS shows its first occurrence only', () => {
  // Outlook's "the last weekday of every month"
  const { events } = parseIcs(
    ics([
      'BEGIN:VEVENT',
      'DTSTART:20261130T090000Z',
      'RRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1',
      'SUMMARY:Month end',
      'END:VEVENT',
    ]),
  )
  expect(events[0]!.rule).toBeDefined()
  const shown = expand(events, new Date(Date.UTC(2026, 10, 1)), new Date(Date.UTC(2027, 1, 1)))
  expect(shown.map((o) => o.start.toISOString())).toEqual(['2026-11-30T09:00:00.000Z'])
})

test('a vCard in Windows-1252 keeps its accents', async () => {
  const text = 'BEGIN:VCARD\r\nVERSION:2.1\r\nN:Müller;Jürgen\r\nFN:Jürgen Müller\r\nEND:VCARD\r\n'
  const bytes = Uint8Array.from([...text].map((c) => c.charCodeAt(0)))
  expect(parseVcf(await fileText(bytes))[0]!.name).toBe('Jürgen Müller')
  // UTF-8 stays UTF-8, its byte-order mark dropped
  const utf8 = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(text)])
  expect(await fileText(utf8)).toBe(text)
})

test('a UTF-8 file folded inside a character reads whole', async () => {
  const description = '会议议程：预算、招聘与新办公室的搬迁计划。'.repeat(8)
  const bytes = new TextEncoder().encode(
    ics(['BEGIN:VEVENT', 'DTSTART:20261110T090000Z', `DESCRIPTION:${description}`, 'END:VEVENT']),
  )
  for (const fold of [
    [13, 10, 32],
    [10, 9],
  ]) {
    const folded: number[] = []
    let length = 0
    for (const byte of bytes) {
      if (length === 75) {
        folded.push(...fold)
        length = 1
      }
      folded.push(byte)
      length = byte === 10 ? 0 : length + 1
    }
    const file = Uint8Array.from(folded)
    // the folds do split characters
    expect(() => new TextDecoder('utf-8', { fatal: true }).decode(file)).toThrow()
    expect(parseIcs(await fileText(file)).events[0]!.description).toBe(description)
  }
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

test('calendar rows keep excluded, added and moved dates', () => {
  const { events } = parseIcs(
    ics([
      'BEGIN:VEVENT',
      'UID:42',
      'DTSTART:20260302T090000Z',
      'RRULE:FREQ=WEEKLY;COUNT=3',
      'EXDATE:20260309T090000Z',
      'RDATE;TZID=Europe/Paris:20260318T100000',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:42',
      'RECURRENCE-ID:20260316T090000Z',
      'DTSTART:20260317T090000Z',
      'END:VEVENT',
    ]),
  )
  const rows = eventRows(events, en, 'en', 'UTC')
  expect(rows[1]![6]).toContain('EXDATE:20260309T090000Z')
  expect(rows[1]![6]).toContain('EXDATE:20260316T090000Z')
  expect(rows[1]![6]).toContain('RDATE;TZID=Europe/Paris:20260318T100000')
  expect(rows[2]![6]).toContain('RECURRENCE-ID:20260316T090000Z')
  expect(new TextDecoder().decode(writeCsv(rows))).toContain('EXDATE:20260309T090000Z')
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
    'Title,Start (UTC),End (UTC),All day,Location,Description,Repeats',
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
  // a sheet name cut at Excel's 31 characters never ends in half an emoji
  const parts = unzipSync(writeXlsx(rows, `${'a'.repeat(30)}🎂`))
  expect(strFromU8(parts['xl/workbook.xml']!)).toContain(`name="${'a'.repeat(30)}"`)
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

test('repeat text keeps the position or the complete rule', () => {
  const describe = (rule: string) =>
    describeRule(
      parseIcs(ics(['BEGIN:VEVENT', 'DTSTART:20240101T090000Z', 'RRULE:' + rule, 'END:VEVENT']))
        .events[0]!.rule!,
      en,
      'en',
    )
  const rule = 'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=1;COUNT=4'
  expect(describe(rule)).toBe(
    'Every month on the first (Monday, Tuesday, Wednesday, Thursday, or Friday), 4 times',
  )
  expect(describe('FREQ=WEEKLY;INTERVAL=2;WKST=SU;BYDAY=TU')).toBe('Every 2 weeks on Tuesday')
  expect(describe('FREQ=MONTHLY;BYMONTH=1,7;BYMONTHDAY=1')).toContain('January and July')
  for (const raw of [
    rule + ';BYHOUR=10',
    rule + ';BYMONTHDAY=1',
    'FREQ=WEEKLY;BYSETPOS=2;BYDAY=MO,FR',
    'FREQ=MONTHLY;BYMONTHDAY=1;BYDAY=TU',
  ])
    expect(describe(raw)).toBe(raw)
})

test('vCard 2.1 keeps a multiline photo', () => {
  const people = parseVcf(
    [
      'BEGIN:VCARD',
      'VERSION:2.1',
      'FN;CHARSET=WINDOWS-1251;ENCODING=QUOTED-PRINTABLE:=C0=',
      '=ED=ED=E0',
      'PHOTO;JPEG;ENCODING=BASE64:',
      '/9j/',
      '2Q==',
      '',
      'END:VCARD',
      'BEGIN:VCARD',
      'VERSION:4.0',
      'FN:Alex',
      'END:VCARD',
    ].join('\r\n'),
  )
  expect(people.map((p) => [p.name, p.photo])).toEqual([
    ['Анна', 'data:image/jpeg;base64,/9j/2Q=='],
    ['Alex', undefined],
  ])
})

test('RDATE keeps additions, exclusions and moves', () => {
  const { events } = parseIcs(
    ics([
      'BEGIN:VEVENT',
      'UID:weekly',
      'DTSTART;TZID=Europe/Paris:20250324T090000',
      'RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20250414T070000Z',
      'RDATE;TZID=Europe/Paris:20250331T090000,20250402T090000,20250414T090000',
      'EXDATE;TZID=Europe/Paris:20250331T090000',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:weekly',
      'RECURRENCE-ID;TZID=Europe/Paris:20250407T090000',
      'DTSTART;TZID=Europe/Paris:20250408T100000',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:days',
      'DTSTART;VALUE=DATE:20250201',
      'RDATE;VALUE=DATE:20250420,20250701',
      'END:VEVENT',
    ]),
  )
  expect(
    expand(events, new Date('2025-03-01'), new Date('2025-05-01')).map((o) =>
      o.start.toISOString().slice(0, 16),
    ),
  ).toEqual([
    '2025-03-24T08:00',
    '2025-04-02T07:00',
    '2025-04-08T08:00',
    '2025-04-14T07:00',
    '2025-04-20T00:00',
  ])
})
