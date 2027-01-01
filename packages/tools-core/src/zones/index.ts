// SPDX-License-Identifier: Apache-2.0
// Time zones (docs/spec/tools.md, Time zones): the clock of a zone at a moment, its days, its
// working hours and its clock changes, all from the runtime's own Intl. Moments are Unix
// milliseconds, days ISO dates (YYYY-MM-DD), times of day minutes after midnight.
export { isZone } from './is-zone'
export { findPlaces, loadPlaces, type Place, type Places } from './places'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** the working hours marked, in minutes after midnight */
export const WORK = { from: 9 * 60, to: 18 * 60 } as const

/** A stretch of time, the end not in it. */
export interface Span {
  from: number
  to: number
}

const formats = new Map<string, Intl.DateTimeFormat>()

/** the fields of a zone's clock; it throws for a zone Intl does not know */
function format(zone: string): Intl.DateTimeFormat {
  let found = formats.get(zone)
  if (!found) {
    found = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      calendar: 'gregory',
      numberingSystem: 'latn',
      hourCycle: 'h23',
      era: 'short',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    })
    formats.set(zone, found)
  }
  return found
}

/** the clock's reading as if it were UTC */
function reading(zone: string, at: number): number {
  const fields: Record<string, string> = {}
  for (const { type, value } of format(zone).formatToParts(at)) fields[type] = value
  const date = new Date(0)
  // the year before 1 is 1 BC
  const year = fields.era === 'BC' ? 1 - +fields.year! : +fields.year!
  date.setUTCFullYear(year, +fields.month! - 1, +fields.day!)
  return date.setUTCHours(+fields.hour!, +fields.minute!, +fields.second!)
}

/** A zone's offset from UTC at a moment, in minutes, east positive. */
export const offsetAt = (zone: string, at: number): number =>
  (reading(zone, at) - Math.floor(at / 1000) * 1000) / MINUTE

/** An offset as people write it: `UTC+5:30`, `UTC−3`, `UTC`. */
export function offsetText(offset: number): string {
  const size = Math.floor(Math.abs(offset))
  if (!size) return 'UTC'
  const minutes = size % 60
  return `UTC${offset < 0 ? '−' : '+'}${Math.floor(size / 60)}${minutes ? `:${String(minutes).padStart(2, '0')}` : ''}`
}

const isoOf = (utc: number) => new Date(utc).toISOString().split('T')[0]!
const utcOf = (day: string) => Date.parse(`${day}T00:00:00Z`)

/** What a zone's clock and calendar show at a moment. */
export function clockAt(zone: string, at: number): { day: string; minutes: number } {
  const utc = reading(zone, at)
  const day = isoOf(utc)
  return { day, minutes: Math.floor((utc - utcOf(day)) / MINUTE) }
}

/** How many days later (or earlier) the calendar of `zone` is than that of `home`. */
export const daysApart = (zone: string, home: string, at: number): number =>
  Math.round((utcOf(clockAt(zone, at).day) - utcOf(clockAt(home, at).day)) / DAY)

/**
 * The moment a zone's clock shows a time. A time shown twice, when the clocks go back, is the
 * first; one that is skipped, when they go forward, is as long after the change as it would have
 * been after the old time.
 */
export function momentOf(zone: string, day: string, minutes: number): number {
  const utc = utcOf(day) + minutes * MINUTE
  const before = offsetAt(zone, utc - DAY)
  const after = offsetAt(zone, utc + DAY)
  const first = utc - before * MINUTE
  const second = utc - after * MINUTE
  return offsetAt(zone, first) !== before && offsetAt(zone, second) === after ? second : first
}

/** A zone's day from midnight to midnight: 23 or 25 hours when its clocks change. */
export function dayOf(zone: string, day: string): Span {
  const from = momentOf(zone, day, 0)
  const to = momentOf(zone, isoOf(utcOf(day) + DAY), 0)
  // a day the calendar left out (Samoa, 30 December 2011) has no hours: those after it stand in
  return { from, to: to > from ? to : from + DAY }
}

/** A zone's working hours within a span, each day's own, weekends too. */
export function workIn(zone: string, { from, to }: Span): Span[] {
  const spans: Span[] = []
  const last = utcOf(clockAt(zone, to).day)
  for (let utc = utcOf(clockAt(zone, from).day); utc <= last; utc += DAY) {
    const start = Math.max(from, momentOf(zone, isoOf(utc), WORK.from))
    const end = Math.min(to, momentOf(zone, isoOf(utc), WORK.to))
    // a day the calendar left out gives the next one's hours a second time
    if (end > start && start !== spans.at(-1)?.from) spans.push({ from: start, to: end })
  }
  return spans
}

/** The times within a span that are working hours in every zone. */
export function commonWork(zones: readonly string[], span: Span): Span[] {
  return zones.reduce<Span[]>(
    (common, zone) => {
      const work = workIn(zone, span)
      return common.flatMap((a) =>
        work
          .map((b) => ({ from: Math.max(a.from, b.from), to: Math.min(a.to, b.to) }))
          .filter(({ from, to }) => to > from),
      )
    },
    [span],
  )
}

/** A change of a zone's clocks: the first moment of the new time, and the offsets around it. */
export interface ClockChange {
  at: number
  before: number
  after: number
}

/** A zone's clock changes within a span, in order; one at its beginning is in it, one at its end is not. */
export function changesIn(zone: string, { from, to }: Span): ClockChange[] {
  const changes: ClockChange[] = []
  // clocks change on a whole minute: the one before a moment still has the time before it
  let before = offsetAt(zone, from - MINUTE)
  for (let start = from; start < to; start += DAY) {
    const end = Math.min(start + DAY, to)
    const after = offsetAt(zone, end - MINUTE)
    if (after === before) continue
    let low = Math.floor(start / MINUTE) - 1
    let high = Math.ceil(end / MINUTE) - 1
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2)
      if (offsetAt(zone, middle * MINUTE) === before) low = middle
      else high = middle
    }
    changes.push({ at: high * MINUTE, before, after })
    before = after
  }
  return changes
}

/** The clock change closest to a moment, at most `days` away. */
export function changeNear(zone: string, at: number, days = 14): ClockChange | undefined {
  const away = (change: ClockChange) => Math.abs(change.at - at)
  return changesIn(zone, { from: at - days * DAY, to: at + days * DAY }).sort(
    (a, b) => away(a) - away(b),
  )[0]
}

/** A moment in every zone, a line each: `Tokyo: Saturday, January 2, 2027 at 2:00 AM (UTC+9)`. */
export const momentText = (
  places: readonly { zone: string; city: string }[],
  at: number,
  lang: string,
): string =>
  places
    .map(({ zone, city }) => {
      const time = new Intl.DateTimeFormat(lang, {
        dateStyle: 'full',
        timeStyle: 'short',
        timeZone: zone,
      }).format(at)
      return `${city}: ${time} (${offsetText(offsetAt(zone, at))})`
    })
    .join('\n')
