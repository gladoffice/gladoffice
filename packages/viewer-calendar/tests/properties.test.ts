// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { fc, field, table } from '../../../tools/testing/properties'
import { parseCsv } from '@gladoffice/xlsx-gateway/glad/csv-import'
import { fileText } from '../src/lines'
import { parseVcf } from '../src/vcard'
import { expand, parseIcs } from '../src/ics'
import { writeCsv } from '../src/table'

it('calendar CSV retains text and protects possible formulas', async () => {
  await fc.assert(
    fc.property(table, (rows) => {
      const values = rows.map((row) =>
        row.map((s) =>
          /^[=@\t\r]/.test(s) || (/^[+-]/.test(s) && !/^[-\d ().]+$/.test(s.slice(1)))
            ? "'" + s
            : s,
        ),
      )
      while (values.at(-1)?.every((s) => !s)) values.pop()
      expect(
        parseCsv(new TextDecoder('utf-8', { ignoreBOM: true }).decode(writeCsv(rows)), ',', true),
      ).toEqual(values)
    }),
  )
})

it('iCalendar and vCard keep escaped text folded even inside a UTF-8 character', async () => {
  await fc.assert(
    fc.property(
      field,
      fc.nat(),
      fc.constantFrom('\r\n', '\n'),
      fc.constantFrom(' ', '\t'),
      async (value, n, nl, space) => {
        const text = 'é' + value.replace(/\r\n?/g, '\n') + '\\n;終'
        const escaped = text.replace(/[\\,;]/g, '\\$&').replaceAll('\n', '\\n')
        const encode = (s: string) => new TextEncoder().encode(s)
        async function folded(before: string[], key: string, after: string[]) {
          const bytes = encode(key + ':' + escaped)
          const at = 1 + (n % (bytes.length - 1))
          return fileText(
            Uint8Array.from([
              ...encode('\ufeff' + before.join(nl) + nl),
              ...bytes.slice(0, at),
              ...encode(nl + space),
              ...bytes.slice(at),
              ...encode(nl + after.join(nl)),
            ]),
          )
        }
        const event = await folded(
          ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'DTSTART:20260301T090000Z'],
          'DESCRIPTION',
          ['END:VEVENT', 'END:VCALENDAR'],
        )
        const card = await folded(['BEGIN:VCARD', 'VERSION:4.0', 'FN:A'], 'NOTE', ['END:VCARD'])
        expect(parseIcs(event).events[0]?.description).toBe(text)
        expect(parseVcf(card)[0]?.note).toBe(text)
      },
    ),
  )
})

const day = 86400000
const weekdays = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
const changes = fc.constantFrom(
  ['America/New_York', '2026-03-08', -5, -4] as const,
  ['America/New_York', '2026-11-01', -4, -5] as const,
  ['Europe/Paris', '2026-03-29', 1, 2] as const,
  ['Europe/Paris', '2026-10-25', 2, 1] as const,
)
it('daily and weekly starts follow local days across clock changes in order, once each', async () => {
  await fc.assert(
    fc.property(
      changes,
      fc.constantFrom('DAILY', 'WEEKLY'),
      fc.integer({ min: 1, max: 4 }),
      fc.integer({ min: 1, max: 40 }),
      fc.subarray(weekdays),
      fc.nat(14),
      ([zone, date, before, after], freq, interval, count, days, skip) => {
        const change = Date.parse(date)
        const start = change - 14 * day
        const from = new Date(start + skip * day),
          to = new Date(change + 21 * day)
        const wanted = ['SU', ...days.filter((d) => d !== 'SU')]
        const stamp = new Date(start).toISOString().slice(0, 10).replaceAll('-', '') + 'T090000'
        const rule =
          'FREQ=' +
          freq +
          ';INTERVAL=' +
          interval +
          ';COUNT=' +
          count +
          ';BYDAY=' +
          wanted.join(',')
        const { events } = parseIcs(
          [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'DTSTART;TZID=' + zone + ':' + stamp,
            'RRULE:' + rule,
            'RDATE;TZID=' + zone + ':' + stamp,
            'END:VEVENT',
            'END:VCALENDAR',
          ].join('\r\n'),
        )
        const expected: number[] = []
        let seen = 0
        for (let d = 0; d < 35; d++) {
          const local = start + d * day
          const period = freq === 'DAILY' ? d : Math.floor((d + 6) / 7)
          if (period % interval || !wanted.includes(weekdays[new Date(local).getUTCDay()]!))
            continue
          if (++seen > count) break
          const time = local + (9 - (local < change ? before : after)) * 3600000
          if (time >= +from && time < +to) expected.push(time)
        }
        expect(expand(events, from, to).map((o) => +o.start)).toEqual(expected)
      },
    ),
  )
})

it('monthly and yearly additions stay inside the range once in date order', async () => {
  await fc.assert(
    fc.property(
      fc.constantFrom('MONTHLY', 'YEARLY'),
      fc.array(fc.integer({ min: 1, max: 12 }), { minLength: 1, maxLength: 6 }),
      fc.integer({ min: 1, max: 5 }),
      (freq, months, interval) => {
        const { events } = parseIcs(
          [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'DTSTART:20250101T120000Z',
            'RRULE:FREQ=' +
              freq +
              ';INTERVAL=' +
              interval +
              ';BYMONTH=' +
              months.join(',') +
              ';BYMONTHDAY=1,-1',
            'END:VEVENT',
            'END:VCALENDAR',
          ].join('\n'),
        )
        const from = new Date('2026-01-01'),
          to = new Date('2031-01-01')
        const times = expand(events, from, to).map((o) => +o.start)
        expect(times).toEqual(
          [...new Set(times.filter((t) => t >= +from && t < +to))].sort((a, b) => a - b),
        )
      },
    ),
  )
})

it('a month-day filter counts from the beginning or end of each month', async () => {
  await fc.assert(
    fc.property(
      fc.constantFrom('DAILY', 'MONTHLY'),
      fc.integer({ min: 1, max: 28 }),
      fc.boolean(),
      fc.integer({ min: 2024, max: 2030 }),
      (freq, index, reverse, year) => {
        const number = reverse ? -index : index
        const dates = Array.from({ length: 12 }, (_, month) =>
          Date.UTC(year, month + (reverse ? 1 : 0), reverse ? 1 - index : index, 9),
        )
        const stamp =
          new Date(dates[0]!).toISOString().slice(0, 10).replaceAll('-', '') + 'T090000Z'
        const { events } = parseIcs(
          [
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'DTSTART:' + stamp,
            'RRULE:FREQ=' + freq + ';BYMONTHDAY=' + number,
            'END:VEVENT',
            'END:VCALENDAR',
          ].join('\n'),
        )
        expect(
          expand(events, new Date(Date.UTC(year, 0)), new Date(Date.UTC(year + 1, 0))).map(
            (o) => +o.start,
          ),
        ).toEqual(dates)
      },
    ),
  )
})
