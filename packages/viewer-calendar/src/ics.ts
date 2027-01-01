// SPDX-License-Identifier: Apache-2.0
/**
 * Our own iCalendar reader (RFC 5545; docs/spec/viewers.md, Calendar and contacts): events
 * with their times in their own time zones (`TZID` through the browser's `Intl` zones, a
 * Windows zone name through CLDR's table, the file's own `VTIMEZONE` for any other name),
 * all-day events, and `RRULE` daily, weekly, monthly and yearly rules with `INTERVAL`, `COUNT`,
 * `UNTIL`, `BYDAY`, `BYMONTHDAY` and `BYMONTH`, expanded for a range, plus RDATEs, less
 * `EXDATE`s and moved occurrences (`RECURRENCE-ID`). All-day dates are kept as UTC midnights.
 * DOM-free.
 */
import { atOnce } from '@gladoffice/platform/slices'
import { wallTime } from '@gladoffice/platform/wall-time'
import { lineSteps, param, unescapeText, type ContentLine } from './lines'
import windowsZones from './windows-zones.json' with { type: 'json' }

// a Map: a TZID such as `constructor` must not find an object's own properties
const WINDOWS_ZONES = new Map<string, string>(Object.entries(windowsZones))

export interface Parts {
  y: number
  m: number
  d: number
  h: number
  mi: number
  s: number
}

type Zone =
  | { kind: 'utc' }
  | { kind: 'floating' }
  | { kind: 'tz'; name: string }
  | { kind: 'own'; observances: Observance[] }

/** a STANDARD or DAYLIGHT part of a file's own zone: its first day, its rule, its offset */
interface Observance {
  start: Parts
  minutes: number
  rule?: Rule | undefined
}

export type Freq = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY'

export interface Rule {
  raw: string
  position?: number
  freq: Freq
  interval: number
  count?: number
  /** the last moment an occurrence may start */
  until?: number
  /** how the until date is shown: the date and the zone to show it in */
  untilShown?: { date: Date; utc: boolean }
  /** weekdays (0 Sunday … 6 Saturday), each with its ordinal in the month (0: every one) */
  byDay: { n: number; day: number }[]
  byMonthDay: number[]
  byMonth: number[]
  wkst: number
  /** the rule has a BY part this reader does not expand: only its first occurrence shows */
  firstOnly?: true
}

export interface CalEvent {
  uid: string
  summary: string
  description: string
  location: string
  organizer: string
  allDay: boolean
  start: Date
  end: Date
  rule?: Rule
  /** the start's wall-clock time in its own zone, for the rule */
  startParts: Parts
  zone: Zone
  rdates: Set<number>
  exdates: Set<number>
  recurrenceLines: string[]
}

/** a time of the event for a program: an event without a zone is clock time and says no `Z` */
export const eventTime = (event: CalEvent, date: Date): string =>
  event.zone.kind === 'floating' ? wallTime(date) : date.toISOString()

export interface Occurrence {
  event: CalEvent
  start: Date
  end: Date
}

const DAY = 86_400_000
/** the first day Outlook gives a zone's parts */
const EXCHANGE_START: Parts = { y: 1601, m: 1, d: 1, h: 0, mi: 0, s: 0 }
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']

function parseParts(value: string): { parts: Parts; date: boolean; utc: boolean } | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim())
  if (!m) return null
  return {
    parts: { y: +m[1]!, m: +m[2]!, d: +m[3]!, h: +(m[4] ?? 0), mi: +(m[5] ?? 0), s: +(m[6] ?? 0) },
    date: m[4] === undefined,
    utc: m[7] === 'Z',
  }
}

const zoneFormats = new Map<string, Intl.DateTimeFormat>()
function zoneFormat(name: string): Intl.DateTimeFormat | null {
  let format = zoneFormats.get(name)
  if (!format) {
    try {
      format = new Intl.DateTimeFormat('en-US', {
        timeZone: name,
        hourCycle: 'h23',
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric',
      })
    } catch {
      return null
    }
    zoneFormats.set(name, format)
  }
  return format
}

/** the zone's offset from UTC at an instant, in ms */
function zoneOffset(name: string, instant: number): number {
  const parts = Object.fromEntries(
    zoneFormat(name)!
      .formatToParts(instant)
      .map((p) => [p.type, Number(p.value)]),
  ) as Record<string, number>
  const wall = Date.UTC(
    parts.year!,
    parts.month! - 1,
    parts.day!,
    parts.hour!,
    parts.minute!,
    parts.second!,
  )
  return wall - Math.floor(instant / 1000) * 1000
}

/** the last clock time up to `wall` at which an observance began (yearly rules, as zones have) */
function onset({ start, rule }: Observance, wall: number): number {
  const at = (day: number) => day * DAY + Date.UTC(1970, 0, 1, start.h, start.mi, start.s)
  const first = at(dayNumber(start.y, start.m, start.d))
  const year = new Date(wall).getUTCFullYear()
  const later = !rule
    ? []
    : [year - 1, year]
        .flatMap((y) =>
          (rule.byMonth.length ? rule.byMonth : [start.m]).flatMap((m) =>
            monthDays(y, m, rule, start.d),
          ),
        )
        .map(at)
        .filter((time) => time > first && time <= (rule.until ?? Infinity))
  return Math.max(-Infinity, ...[first, ...later].filter((time) => time <= wall))
}

/** the file's own zone's offset at a clock time; before its first observance, the first listed */
function ownOffset(observances: Observance[], wall: number): number {
  const begun = observances.map((one) => ({ at: onset(one, wall), minutes: one.minutes }))
  return begun.reduce((last, one) => (one.at > last.at ? one : last)).minutes
}

/** the instant of a wall-clock time in a zone */
function toInstant(p: Parts, zone: Zone): number {
  const wall = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s)
  switch (zone.kind) {
    case 'utc':
      return wall
    case 'floating':
      return new Date(p.y, p.m - 1, p.d, p.h, p.mi, p.s).getTime()
    case 'own':
      return wall - ownOffset(zone.observances, wall) * 60_000
    case 'tz': {
      let guess = wall - zoneOffset(zone.name, wall)
      guess = wall - zoneOffset(zone.name, guess)
      return guess
    }
  }
}

function parseOffset(text: string | undefined): number | null {
  const m = /^([+-])(\d{2})(\d{2})/.exec(text?.trim() ?? '')
  return m ? (m[1] === '-' ? -1 : 1) * (+m[2]! * 60 + +m[3]!) : null
}

function parseDuration(text: string): number | null {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(
    text.trim(),
  )
  if (!m) return null
  const ms =
    ((+(m[2] ?? 0) * 7 + +(m[3] ?? 0)) * 24 * 3600 +
      +(m[4] ?? 0) * 3600 +
      +(m[5] ?? 0) * 60 +
      +(m[6] ?? 0)) *
    1000
  return m[1] === '-' ? -ms : ms
}

const EXPANDED = new Set('FREQ INTERVAL COUNT UNTIL WKST BYDAY BYMONTHDAY BYMONTH'.split(' '))

function parseRule(text: string, eventZone: Zone): Rule | undefined {
  const fields = new Map(
    text.split(';').map((pair) => {
      const [k = '', v = ''] = pair.split('=')
      return [k.trim().toUpperCase(), v.trim()]
    }),
  )
  const freq = fields.get('FREQ')?.toUpperCase()
  if (freq !== 'DAILY' && freq !== 'WEEKLY' && freq !== 'MONTHLY' && freq !== 'YEARLY')
    return undefined
  const numbers = (key: string) =>
    (fields.get(key) ?? '')
      .split(',')
      .map(Number)
      .filter((n) => Number.isInteger(n) && n !== 0)
  const rule: Rule = {
    raw: text,
    freq,
    interval: Math.max(1, Number(fields.get('INTERVAL')) || 1),
    byDay: (fields.get('BYDAY') ?? '')
      .split(',')
      .map((item) => /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/i.exec(item.trim()))
      .filter((m) => m !== null)
      .map((m) => ({ n: Number(m[1] ?? 0), day: WEEKDAYS.indexOf(m[2]!.toUpperCase()) })),
    byMonthDay: numbers('BYMONTHDAY'),
    byMonth: numbers('BYMONTH').filter((n) => n >= 1 && n <= 12),
    wkst: Math.max(0, WEEKDAYS.indexOf(fields.get('WKST')?.toUpperCase() ?? 'MO')),
  }
  const extra = [...fields.keys()].filter((key) => !EXPANDED.has(key))
  if (extra.length) rule.firstOnly = true
  if (
    extra.length === 1 &&
    extra[0] === 'BYSETPOS' &&
    freq === 'MONTHLY' &&
    rule.byDay.length &&
    rule.byDay.every((d) => !d.n)
  )
    rule.position = Number(fields.get('BYSETPOS'))
  const count = Number(fields.get('COUNT'))
  if (Number.isInteger(count) && count > 0) rule.count = count
  const until = parseParts(fields.get('UNTIL') ?? '')
  if (until) {
    const zone: Zone = until.utc || until.date ? { kind: 'utc' } : eventZone
    // a date-only UNTIL includes its whole day
    rule.until = toInstant(until.parts, zone) + (until.date ? DAY - 1 : 0)
    rule.untilShown = {
      date: new Date(
        until.date ? Date.UTC(until.parts.y, until.parts.m - 1, until.parts.d) : rule.until,
      ),
      utc: until.utc || until.date,
    }
  }
  return rule
}

/** the events, and how many to-dos (`VTODO`) the file has beside them, which are only counted */
export const parseIcs = (text: string): Calendar => atOnce(icsSteps(text))

interface Calendar {
  events: CalEvent[]
  todos: number
}

/** `parseIcs` in small steps (`inSlices`): a calendar of 50,000 events takes a second */
export function* icsSteps(text: string): Generator<void, Calendar> {
  const lines = yield* lineSteps(text)
  const todos = lines.filter((l) => l.name === 'BEGIN' && /^VTODO$/i.test(l.value.trim())).length
  // the file's own time zones, for names Intl does not know
  const own = new Map<string, Observance[]>()
  let tzid = ''
  let open: Partial<Observance> | null = null
  for (const line of lines) {
    yield
    const part = /^(?:STANDARD|DAYLIGHT)$/i.test(line.value.trim())
    if (line.name === 'TZID') tzid = line.value.trim()
    else if (line.name === 'BEGIN' && part) open = {}
    else if (line.name === 'END' && part) {
      const { start = EXCHANGE_START, minutes, rule } = open ?? {}
      if (minutes !== undefined) own.set(tzid, [...(own.get(tzid) ?? []), { start, minutes, rule }])
      open = null
    } else if (open && line.name === 'DTSTART') open.start = parseParts(line.value)?.parts
    else if (open && line.name === 'RRULE') open.rule = parseRule(line.value, { kind: 'utc' })
    else if (open && line.name === 'TZOFFSETTO') open.minutes = parseOffset(line.value) ?? undefined
  }
  const zoneOf = (line: ContentLine, utc = false): Zone => {
    if (utc) return { kind: 'utc' }
    const name = param(line, 'TZID')?.replace(/^\//, '')
    if (!name) return { kind: 'floating' }
    if (zoneFormat(name)) return { kind: 'tz', name }
    const iana = WINDOWS_ZONES.get(name)
    if (iana && zoneFormat(iana)) return { kind: 'tz', name: iana }
    const observances = own.get(name)
    return observances ? { kind: 'own', observances } : { kind: 'floating' }
  }

  const events: CalEvent[] = []
  const moved = new Map<string, number[]>()
  let depth = 0
  let props: ContentLine[] | null = null
  for (const line of lines) {
    yield
    if (line.name === 'BEGIN') {
      if (line.value.trim().toUpperCase() === 'VEVENT' && props === null) {
        props = []
        depth = 0
      } else if (props) depth++
      continue
    }
    if (line.name === 'END' && props) {
      if (depth > 0) {
        depth--
        continue
      }
      const event = readEvent(props, zoneOf, moved)
      if (event) events.push(event)
      props = null
      continue
    }
    // the properties of an alarm inside the event are not the event's
    if (props && depth === 0) props.push(line)
  }
  for (const event of events)
    if (event.rule || event.rdates.size)
      for (const instant of moved.get(event.uid) ?? []) event.exdates.add(instant)
  return { events, todos }
}

function readEvent(
  props: ContentLine[],
  zoneOf: (line: ContentLine, utc?: boolean) => Zone,
  moved: Map<string, number[]>,
): CalEvent | null {
  const get = (name: string) => props.find((p) => p.name === name)
  const textOf = (name: string) => {
    const line = get(name)
    return line ? unescapeText(line.value) : ''
  }
  const startLine = get('DTSTART')
  const start = startLine && parseParts(startLine.value)
  if (!startLine || !start) return null
  const allDay = start.date || param(startLine, 'VALUE')?.toUpperCase() === 'DATE'
  const zone: Zone = allDay ? { kind: 'utc' } : zoneOf(startLine, start.utc)
  const startParts = allDay ? { ...start.parts, h: 0, mi: 0, s: 0 } : start.parts
  const startAt = toInstant(startParts, zone)
  let endAt = startAt + (allDay ? DAY : 0)
  const endLine = get('DTEND') ?? get('DUE')
  const end = endLine && parseParts(endLine.value)
  const duration = get('DURATION')
  if (endLine && end)
    endAt = allDay
      ? toInstant({ ...end.parts, h: 0, mi: 0, s: 0 }, zone)
      : toInstant(end.parts, zoneOf(endLine, end.utc))
  else if (duration) endAt = startAt + (parseDuration(duration.value) ?? 0)
  if (endAt < startAt) endAt = startAt

  const uid = textOf('UID')
  const exdates = new Set<number>()
  const rdates = new Set<number>()
  for (const line of props) {
    if (line.name !== 'EXDATE' && line.name !== 'RDATE') continue
    const dates = line.name === 'EXDATE' ? exdates : rdates
    for (const value of line.value.split(',')) {
      const parsed = parseParts(value)
      if (!parsed) continue
      dates.add(
        allDay || parsed.date
          ? Date.UTC(parsed.parts.y, parsed.parts.m - 1, parsed.parts.d)
          : toInstant(parsed.parts, zoneOf(line, parsed.utc)),
      )
    }
  }
  const recurrence = get('RECURRENCE-ID')
  const recurrenceAt = recurrence && parseParts(recurrence.value)
  if (recurrence && recurrenceAt && uid)
    moved.set(uid, [
      ...(moved.get(uid) ?? []),
      recurrenceAt.date
        ? Date.UTC(recurrenceAt.parts.y, recurrenceAt.parts.m - 1, recurrenceAt.parts.d)
        : toInstant(recurrenceAt.parts, zoneOf(recurrence, recurrenceAt.utc)),
    ])
  const ruleLine = get('RRULE')
  const rule = ruleLine && !recurrence ? parseRule(ruleLine.value, zone) : undefined
  const organizer = get('ORGANIZER')
  const event: CalEvent = {
    uid,
    summary: textOf('SUMMARY'),
    description: textOf('DESCRIPTION'),
    location: textOf('LOCATION'),
    organizer: organizer
      ? (param(organizer, 'CN') ?? organizer.value.replace(/^mailto:/i, ''))
      : '',
    allDay,
    start: new Date(startAt),
    end: new Date(endAt),
    startParts,
    zone,
    rdates,
    exdates,
    recurrenceLines: props
      .filter((p) => p.name === 'RDATE' || p.name === 'RECURRENCE-ID')
      .map((p) => p.raw),
  }
  if (rule) event.rule = rule
  return event
}

// ---- expansion ----

const dayNumber = (y: number, m: number, d: number) => Math.round(Date.UTC(y, m - 1, d) / DAY)
const weekday = (day: number) => (((day + 4) % 7) + 7) % 7
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()

/** a BYMONTHDAY number as a day of a month so long: -1 is its last */
const fromStart = (n: number, length: number) => (n > 0 ? n : length + n + 1)

/** the days of one month a monthly or yearly rule picks */
function monthDays(y: number, m: number, rule: Rule, startDay: number): number[] {
  const length = daysInMonth(y, m)
  let days: number[] | null = null
  if (rule.byMonthDay.length)
    days = rule.byMonthDay.map((n) => fromStart(n, length)).filter((d) => d >= 1 && d <= length)
  if (rule.byDay.length) {
    const picked: number[] = []
    for (const { n, day } of rule.byDay) {
      const all: number[] = []
      for (let d = 1; d <= length; d++) if (weekday(dayNumber(y, m, d)) === day) all.push(d)
      if (n === 0) picked.push(...all)
      else {
        const one = n > 0 ? all[n - 1] : all[all.length + n]
        if (one !== undefined) picked.push(one)
      }
    }
    days = days ? days.filter((d) => picked.includes(d)) : picked
  }
  days ??= startDay <= length ? [startDay] : []
  return [...new Set(days)].sort((a, b) => a - b).map((d) => dayNumber(y, m, d))
}

/** the days of the k-th period of the rule, in order */
function periodDays(event: CalEvent, rule: Rule, k: number): { first: number; days: number[] } {
  const { y, m, d } = event.startParts
  const startDay = dayNumber(y, m, d)
  const inMonthDays = (day: number) => {
    if (!rule.byMonthDay.length) return true
    const at = new Date(day * DAY)
    const length = daysInMonth(at.getUTCFullYear(), at.getUTCMonth() + 1)
    return rule.byMonthDay.some((n) => fromStart(n, length) === at.getUTCDate())
  }
  const inMonths = (day: number) => {
    if (!rule.byMonth.length) return true
    return rule.byMonth.includes(new Date(day * DAY).getUTCMonth() + 1)
  }
  switch (rule.freq) {
    case 'DAILY': {
      const day = startDay + k * rule.interval
      const keep =
        inMonths(day) &&
        (!rule.byDay.length || rule.byDay.some((b) => b.day === weekday(day))) &&
        inMonthDays(day)
      return { first: day, days: keep ? [day] : [] }
    }
    case 'WEEKLY': {
      const weekStart = startDay - ((weekday(startDay) - rule.wkst + 7) % 7) + k * rule.interval * 7
      const wanted = rule.byDay.length ? rule.byDay.map((b) => b.day) : [weekday(startDay)]
      const days = [...new Set(wanted.map((day) => weekStart + ((day - rule.wkst + 7) % 7)))]
        .sort((a, b) => a - b)
        .filter(inMonths)
      return { first: weekStart, days }
    }
    case 'MONTHLY': {
      const index = m - 1 + k * rule.interval
      const year = y + Math.floor(index / 12)
      const month = (index % 12) + 1
      const days =
        rule.byMonth.length && !rule.byMonth.includes(month) ? [] : monthDays(year, month, rule, d)
      return { first: dayNumber(year, month, 1), days }
    }
    case 'YEARLY': {
      const year = y + k * rule.interval
      const months = rule.byMonth.length ? [...new Set(rule.byMonth)] : [m]
      return {
        first: dayNumber(year, 1, 1),
        days: [...months].sort((a, b) => a - b).flatMap((month) => monthDays(year, month, rule, d)),
      }
    }
  }
}

const MAX_PERIODS = 100_000

/** every occurrence of the events that overlaps [from, to), in start order */
export function expand(events: CalEvent[], from: Date, to: Date): Occurrence[] {
  const out: Occurrence[] = []
  const lo = from.getTime()
  const hi = to.getTime()
  for (const event of events) {
    const duration = event.end.getTime() - event.start.getTime()
    const rule = event.rule
    const add = (instant: number) => {
      if (instant < hi && instant + Math.max(duration, 1) > lo && !event.exdates.has(instant))
        out.push({ event, start: new Date(instant), end: new Date(instant + duration) })
    }
    for (const instant of event.rdates) add(instant)
    if (!rule || rule.firstOnly) {
      if (!event.rdates.has(event.start.getTime())) add(event.start.getTime())
      continue
    }
    const { y, m, d } = event.startParts
    const startDay = dayNumber(y, m, d)
    const lastDay = Math.ceil(hi / DAY) + 1
    let count = 0
    let done = false
    for (let k = 0; k < MAX_PERIODS && !done; k++) {
      const { first, days } = periodDays(event, rule, k)
      if (first > lastDay) break
      for (const day of days) {
        if (day < startDay) continue
        const date = new Date(day * DAY)
        const instant = toInstant(
          {
            ...event.startParts,
            y: date.getUTCFullYear(),
            m: date.getUTCMonth() + 1,
            d: date.getUTCDate(),
          },
          event.zone,
        )
        if (instant < event.start.getTime()) continue
        if (rule.until !== undefined && instant > rule.until) {
          done = true
          break
        }
        count++
        if (rule.count !== undefined && count > rule.count) {
          done = true
          break
        }
        if (instant >= hi) {
          done = true
          break
        }
        if (!event.rdates.has(instant)) add(instant)
      }
    }
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime())
}
