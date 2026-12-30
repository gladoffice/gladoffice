// SPDX-License-Identifier: Apache-2.0
/**
 * Events and contacts as rows for Save As CSV and XLSX: a heading row in the reader's
 * language, then one row per event (a repeating event once, its rule as text) or contact.
 * Times are written `YYYY-MM-DD HH:mm` in the reader's time zone, which the headings
 * name; all-day events as dates, their last day included. DOM-free.
 */
import type { CalEvent } from './ics'
import type { Strings } from './i18n'
import { describeRule } from './rule-text'
import type { Contact } from './vcard'

const pad = (n: number) => String(n).padStart(2, '0')

/** `YYYY-MM-DD` of a UTC midnight */
const isoDate = (date: Date) =>
  `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`

/** `YYYY-MM-DD HH:mm` in a time zone (the reader's own when none is given) */
function isoDateTime(date: Date, timeZone?: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  ) as Record<string, string>
  return `${parts.year}-${pad(+parts.month!)}-${pad(+parts.day!)} ${pad(+parts.hour!)}:${pad(+parts.minute!)}`
}

/** the last day an all-day event covers (its end is the next day's midnight) */
export const lastDay = (event: CalEvent) =>
  new Date(Math.max(event.start.getTime(), event.end.getTime() - 86_400_000))

export function eventRows(
  events: CalEvent[],
  strings: Strings,
  lang: string,
  timeZone?: string,
): string[][] {
  const zone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  const head = [
    strings.title,
    `${strings.start} (${zone})`,
    `${strings.end} (${zone})`,
    strings.allDay,
    strings.location,
    strings.description,
    strings.repeats,
  ]
  return [
    head,
    ...events.map((event) => [
      event.summary,
      event.allDay ? isoDate(event.start) : isoDateTime(event.start, timeZone),
      event.allDay ? isoDate(lastDay(event)) : isoDateTime(event.end, timeZone),
      event.allDay ? strings.yes : strings.no,
      event.location,
      event.description,
      [
        ...(event.rule ? [describeRule(event.rule, strings, lang)] : []),
        ...Array.from(event.exdates, (instant) => {
          const date = new Date(instant)
          return event.allDay
            ? `EXDATE;VALUE=DATE:${isoDate(date).replaceAll('-', '')}`
            : `EXDATE:${date.toISOString().replace(/[-:]|\.000/g, '')}`
        }),
        ...event.recurrenceLines,
      ].join('\n'),
    ]),
  ]
}

export function contactRows(contacts: Contact[], strings: Strings): string[][] {
  const values = (list: { value: string }[]) => list.map((item) => item.value).join('; ')
  return [
    [
      strings.name,
      strings.organization,
      strings.jobTitle,
      strings.phones,
      strings.emails,
      strings.addresses,
      strings.birthday,
      strings.note,
    ],
    ...contacts.map((c) => [
      c.name,
      c.org,
      c.title,
      values(c.phones),
      values(c.emails),
      values(c.addresses),
      c.birthday,
      c.note,
    ]),
  ]
}

/** CSV (RFC 4180) with a UTF-8 byte-order mark, so spreadsheet programs read it as UTF-8 */
export function writeCsv(rows: string[][]): Uint8Array {
  const cell = (value: string) => {
    // a value a spreadsheet would run as a formula is written as text; after + or - only a
    // number or a phone number stays, which no spreadsheet can turn into a call
    const formula = /^[=@\t\r]|^[+-](?![\d ().-]+$)/.test(value)
    const safe = formula ? `'${value}` : value
    return /[",\r\n]/.test(safe) || safe !== value ? `"${safe.replace(/"/g, '""')}"` : safe
  }
  const text = rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n'
  return new TextEncoder().encode(`\uFEFF${text}`)
}
