// SPDX-License-Identifier: Apache-2.0
// `everyday zones`, `dates` and `holidays` (docs/spec/tools.md, Command line and MCP). Cities and
// holidays come from the package's own data, the holidays of one country or region at a time.
import { isoDate, isoParts } from '@gladoffice/i18n/calendar'
import { regionAliases, regionName } from '@gladoffice/i18n/region-name'
import { normalize } from '@gladoffice/i18n/search-rank'
import {
  addWorkingDays,
  ageOn,
  daysBetween,
  shiftDate,
  spanBetween,
  weekNumber,
  workingDays,
  type Span,
} from '@gladoffice/tools-core/dates'
import {
  holidayCalendar,
  holidayName,
  holidayParts,
  partName,
  type Holiday,
  type HolidayCalendar,
  type HolidayFile,
} from '@gladoffice/tools-core/holidays'
import {
  changeNear,
  clockAt,
  daysApart,
  findPlaces,
  loadPlaces,
  momentOf,
  momentText,
  offsetAt,
  offsetText,
  type Place,
  type Places,
} from '@gladoffice/tools-core/zones'
import { holidayCodes, holidayFile } from '../../resources'
import type { CommandResult } from '../../result'
import { didYouMean } from '../../suggest'
import { has, needed, text, wrong, type Input } from './input'

const WEEKDAYS = new Intl.DateTimeFormat('en', { weekday: 'long', timeZone: 'UTC' })
const weekdayOf = (day: string) => WEEKDAYS.format(Date.parse(`${day}T00:00:00Z`))

/** the first place of each time zone, to choose from */
const choices = (some: readonly Place[]) =>
  some
    .filter(({ zone }, at) => some.findIndex((each) => each.zone === zone) === at)
    .map(({ id }) => id)

function oneZone(typed: string, fitting: readonly Place[]): void {
  if (fitting.some(({ zone }) => zone !== fitting[0]!.zone))
    throw wrong(
      `${typed.slice(0, 60)} has more than one time zone`,
      'give one of detail.supported',
      choices(fitting),
    )
}

function placeOf(places: Places, typed: string): Place {
  const name = normalize(typed)
  // the name of a country or region goes first: for some, as Portugal, one of its zones has it too
  const regions = new Set(
    holidayCodes()
      .filter((code) => regionAliases(code, 'en').some((alias) => normalize(alias) === name))
      .map((code) => regionName(code, 'en')),
  )
  // the holidays have no Antarctica, which has many zones
  const within = places.all.filter(
    ({ region }) => region && (regions.has(region) || normalize(region) === name),
  )
  oneZone(typed, within)
  const own = places.of(typed)
  if (own) return own
  const found = findPlaces(places, typed)
  const named = new Set<Place>(
    places.all.filter(({ fields }) => fields.name === name || fields.others?.includes(name)),
  )
  const cities = found.filter((place) => named.has(place))
  // a country or region with one time zone is as good as its city
  const fitting = cities.length ? cities : within
  if (!fitting.length)
    throw wrong(
      `no city or time zone is called ${typed.slice(0, 60)}`,
      'give a large city in English, or a time zone such as Europe/Paris',
      found.length ? choices(found).slice(0, 20) : undefined,
      'target_not_found',
    )
  oneZone(typed, fitting)
  return fitting[0]!
}

export async function zones(input: Input): Promise<CommandResult> {
  const places = await loadPlaces('en')
  const from = placeOf(places, text(input, 'from') ?? 'UTC')
  const wanted = Array.isArray(input.to) ? input.to : needed(input, 'to').split(',')
  const to = wanted.map((each: unknown) => placeOf(places, needed({ to: each }, 'to')))

  const asked = text(input, 'at')
  const [, day = '', hour = '', minute = ''] =
    /^(\d{4}-\d{2}-\d{2})[T ](\d{1,2}):(\d{2})$/.exec(asked ?? '') ?? []
  if (asked && (!isoParts(day) || Number(hour) > 23 || Number(minute) > 59))
    throw wrong(
      `\`at\` is no day and time: ${asked.slice(0, 60)}`,
      'write 2027-03-15 09:00, the time in `from`',
    )
  const minutes = Number(hour) * 60 + Number(minute)
  const at = asked ? momentOf(from.zone, day, minutes) : Date.now()
  const skipped = asked && clockAt(from.zone, at).minutes !== minutes
  const note = skipped
    ? `${from.city} skips ${asked} as its clocks go forward; this is the time after the change`
    : undefined

  const shown = [from, ...to]
  const clocks = shown.map(({ city, region, zone }) => {
    const clock = clockAt(zone, at)
    const change = changeNear(zone, at)
    const two = (n: number) => String(n).padStart(2, '0')
    return {
      place: city,
      ...(region ? { region } : {}),
      zone,
      date: clock.day,
      weekday: weekdayOf(clock.day),
      time: `${two(Math.floor(clock.minutes / 60))}:${two(clock.minutes % 60)}`,
      offset: offsetText(offsetAt(zone, at)),
      days_apart: daysApart(zone, from.zone, at),
      ...(change
        ? {
            clock_change: {
              at: new Date(change.at).toISOString(),
              from: offsetText(change.before),
              to: offsetText(change.after),
            },
          }
        : {}),
    }
  })
  return {
    // Intl puts a narrow space before AM, which a terminal may not show
    summary: [momentText(shown, at, 'en').replaceAll('\u202f', ' '), ...(note ? [note] : [])].join(
      '\n',
    ),
    detail: { at: new Date(at).toISOString(), clocks, ...(note ? { note } : {}) },
  }
}

interface Region {
  file: HolidayFile
  calendar: HolidayCalendar
  /** the state's name and the country's or region's */
  name: string
  /** states were to choose from and none was */
  anyState: boolean
}

function regionCode(typed: string): string {
  const codes = holidayCodes()
  const code = typed.toUpperCase()
  if (codes.includes(code)) return code
  const name = normalize(typed)
  const names = new Map(codes.map((each) => [normalize(regionName(each, 'en')), each]))
  const named = names.get(name)
  if (named) return named
  // "China" alone may be any of four
  const meant = codes.filter((each) =>
    regionAliases(each, 'en').some((alias) => normalize(alias) === name),
  )
  const near = didYouMean(name, [...names.keys()])
  const guess = near && names.get(near)
  throw wrong(
    meant.length
      ? `${typed.slice(0, 60)} stands for more than one list of holidays`
      : `no holidays are known for a country or region called ${typed.slice(0, 60)}`,
    guess
      ? `did you mean ${regionName(guess, 'en')} (${guess})?`
      : 'give its two-letter ISO 3166 code, such as GB, or its English name',
    meant.length ? meant.map((each) => `${each} (${regionName(each, 'en')})`) : undefined,
    meant.length ? 'invalid_argument' : 'target_not_found',
  )
}

function regionOf(input: Input): Region {
  const file = holidayFile(regionCode(needed(input, 'country')))
  const country = regionName(file.code, 'en')
  const typed = text(input, 'state')
  if (!typed)
    return { file, calendar: holidayCalendar(file), name: country, anyState: !!file.parts?.length }
  const states = holidayParts(file, 'en')
  const state = states.find(({ value, label }) =>
    [value, label].some((each) => normalize(each) === normalize(typed)),
  )
  if (!state)
    throw wrong(
      states.length
        ? `${country} has no state or province called ${typed.slice(0, 60)}`
        : `the data has no states or provinces of ${country}`,
      states.length ? 'use one of detail.supported' : 'leave `state` out',
      states.map(({ value, label }) => `${value} (${label})`),
      'target_not_found',
    )
  return {
    file,
    calendar: holidayCalendar(file, state.value),
    name: `${state.label}, ${country}`,
    anyState: false,
  }
}

const noData = ({ calendar, name }: Region, first: number, last = first) =>
  wrong(
    `there are no public holidays of ${name} for ${first === last ? first : `all of ${first} to ${last}`}: the data has ${calendar.years[0]} to ${calendar.years[1]}`,
    undefined,
    undefined,
    'out_of_range',
  )

/** what the reader has to know about the holidays of these years */
function notes({ file, calendar, anyState }: Region, first: number, last: number): string[] {
  const [from, to] = calendar.complete
  return [
    ...(first < from || last > to
      ? [`not every public holiday is known before ${from} or after ${to}`]
      : []),
    ...(file.announced && last > file.announced
      ? [
          `days off and make-up working days are announced up to ${file.announced}; later ones are not known yet`,
        ]
      : []),
    ...(file.regional
      ? ['states or provinces have holidays of their own, which the data does not have']
      : []),
    ...(anyState
      ? [
          `${file.base ? `these are those of ${partName(file.base, 'en')}; ` : ''}holidays differ by state: give \`state\`, one of ${holidayParts(
            file,
            'en',
          )
            .map(({ value, label }) => `${value} (${label})`)
            .join(', ')}`,
        ]
      : []),
  ]
}

function listed({ date, names, ...kind }: Holiday, calendar: HolidayCalendar) {
  const { name, beside } = holidayName(names, 'en', calendar.lang)
  return {
    date,
    weekday: weekdayOf(date),
    name,
    ...(beside ? { local_name: beside.name } : {}),
    // the day off in place of a holiday, one swapped for a working weekend day, a day that may move
    ...(kind.substitute ? { substitute: true } : {}),
    ...(kind.bridge ? { bridge: true } : {}),
    ...(kind.approximate ? { approximate: true } : {}),
  }
}

export function holidays(input: Input): CommandResult {
  const region = regionOf(input)
  const { calendar, file, name } = region
  const typed = needed(input, 'year')
  const year = /^\d{1,4}$/.test(typed) ? Number(typed) : 0
  if (!year) throw wrong(`\`year\` is no year: ${typed.slice(0, 60)}`, 'write four digits')
  if (year < calendar.years[0] || year > calendar.years[1]) throw noData(region, year)
  const days = calendar.holidays(year).map((holiday) => listed(holiday, calendar))
  const worked = calendar.worked(year)
  const said = [
    ...notes(region, year, year),
    ...(days.some((day) => day.approximate) ? ['an approximate day may still move by a day'] : []),
  ]
  const marks = (day: (typeof days)[number]) =>
    (['substitute', 'bridge', 'approximate'] as const).filter((mark) => day[mark])
  return {
    summary: [
      `Public holidays of ${name}, ${year}:`,
      ...days.map((day) =>
        [
          `${day.date} ${day.weekday}: ${day.name}`,
          ...(day.local_name ? [`(${day.local_name})`] : []),
          ...(marks(day).length ? [`[${marks(day).join(', ')}]`] : []),
        ].join(' '),
      ),
      ...(worked.length ? [`Weekend days that are worked: ${worked.join(', ')}`] : []),
      ...said.map((note) => `Note: ${note}`),
    ].join('\n'),
    detail: {
      country: file.code,
      name,
      year,
      holidays: days,
      ...(worked.length ? { worked_weekend_days: [...worked] } : {}),
      ...(said.length ? { notes: said } : {}),
      data_of: file.asOf,
    },
  }
}

function dayOf(input: Input, field: string): string {
  const typed = needed(input, field)
  if (typed.toLowerCase() === 'today') return isoDate(new Date())
  if (!isoParts(typed))
    throw wrong(`\`${field}\` is no day: ${typed.slice(0, 60)}`, 'write 2027-03-15, or today')
  return typed
}

const about = (date: string) => ({
  date,
  weekday: weekdayOf(date),
  iso_week: weekNumber(date, 1),
})
const said = (date: string) => `${date} (${weekdayOf(date)})`

const count = (n: number, one: string) => `${n} ${one}${Math.abs(n) === 1 ? '' : 's'}`
const spanText = ({ years, months, days }: Span) =>
  [
    ...(years ? [count(years, 'year')] : []),
    ...(months ? [count(months, 'month')] : []),
    ...(days || !(years || months) ? [count(days, 'day')] : []),
  ].join(', ')

/** `1 year 2 weeks`, `-10 days`, `3` (days) */
function duration(typed: string): Partial<Span & { weeks: number }> {
  const sum = { years: 0, months: 0, weeks: 0, days: 0 }
  const part = /([+-]?\d{1,7})\s*(year|month|week|day)s?(?:\s*(?:,|and)\s*|\s+|$)/gi
  const left = typed.replace(part, (_, n: string, unit: string) => {
    sum[`${unit.toLowerCase()}s` as keyof typeof sum] += Number(n)
    return ''
  })
  if (/^[+-]?\d{1,7}$/.test(left) && left === typed) return { days: Number(left) }
  if (left || !typed)
    throw wrong(
      `\`add\` is no time: ${typed.slice(0, 60)}`,
      'write whole years, months, weeks and days, such as 1 year 2 weeks or -10 days',
    )
  return sum
}

const tooFar = () =>
  wrong(
    'that is too far away: days are of the years 1 to 9999, working days are counted over 200 years at most',
    undefined,
    undefined,
    'out_of_range',
  )

function workingBetween(input: Input, from: string, to: string): CommandResult {
  const region = regionOf(input)
  const found = workingDays(from, to, region.calendar)
  if (!found) throw tooFar()
  const [first, last] = [from, to].map((day) => Number(day.slice(0, 4))).sort((a, b) => a - b)
  if (found.outside) throw noData(region, first!, last)
  const off = found.holidays.map((holiday) => listed(holiday, region.calendar))
  const more = notes(region, first!, last!)
  return {
    summary: [
      `${count(found.working, 'working day')} in ${region.name} from ${said(from)} to ${said(to)}, both counted`,
      `Not counted: ${count(found.weekend, 'weekend day')}, ${count(off.length, 'public holiday')}${off.length ? ` (${off.map(({ date, name }) => `${date} ${name}`).join(', ')})` : ''}`,
      ...(found.madeUp ? [`Counted: ${count(found.madeUp, 'weekend day')} worked`] : []),
      ...more.map((note) => `Note: ${note}`),
    ].join('\n'),
    detail: {
      from: about(from),
      to: about(to),
      working_days: found.working,
      weekend_days: found.weekend,
      worked_weekend_days: found.madeUp,
      holidays: off,
      ...(more.length ? { notes: more } : {}),
    },
  }
}

function workingAfter(input: Input, from: string): CommandResult {
  const region = regionOf(input)
  const typed = needed(input, 'add')
  const [, n] = /^([+-]?\d{1,7})(?:\s*(?:working\s+)?days?)?$/i.exec(typed) ?? []
  if (n === undefined)
    throw wrong(
      `\`add\` is no number of working days: ${typed.slice(0, 60)}`,
      'write a whole number, such as 10 or -5',
    )
  const found = addWorkingDays(from, Number(n), region.calendar)
  const first = Number(from.slice(0, 4))
  if (!found) throw tooFar()
  const last = Number(found.date.slice(0, 4))
  if (found.outside) throw noData(region, Math.min(first, last), Math.max(first, last))
  const more = notes(region, Math.min(first, last), Math.max(first, last))
  return {
    summary: [
      `${count(Number(n), 'working day')} from ${said(from)} in ${region.name}: ${said(found.date)}`,
      ...more.map((note) => `Note: ${note}`),
    ].join('\n'),
    detail: {
      from: about(from),
      result: about(found.date),
      ...(more.length ? { notes: more } : {}),
    },
  }
}

export function dates(input: Input): CommandResult {
  const { working } = input
  if (working !== undefined && typeof working !== 'boolean')
    throw wrong('`working` is true or false')
  if (!working)
    for (const field of ['country', 'state'])
      if (has(input, field))
        throw wrong(`\`${field}\` is for working days`, 'give `working` too, or leave it out')
  if (has(input, 'to') && has(input, 'add')) throw wrong('dates takes either `to` or `add`')

  if (has(input, 'birth')) {
    if (has(input, 'from') || has(input, 'add') || working)
      throw wrong('with `birth`, dates takes `to` only: the day to tell the age on')
    const birth = dayOf(input, 'birth')
    const on = has(input, 'to') ? dayOf(input, 'to') : isoDate(new Date())
    const age = ageOn(birth, on)
    if (!age) throw wrong(`${birth} is after ${on}`, undefined, undefined, 'out_of_range')
    const { total, next, ...span } = age
    return {
      summary: `born ${said(birth)}, on ${on}: ${spanText(span)} old (${count(total, 'day')})${next ? `; ${next.age} on ${said(next.date)}, in ${count(next.days, 'day')}` : ''}`,
      detail: {
        birth: about(birth),
        on: about(on),
        ...span,
        days_in_all: total,
        ...(next ? { next_birthday: next } : {}),
      },
    }
  }

  const from = dayOf(input, 'from')
  if (has(input, 'to')) {
    const to = dayOf(input, 'to')
    if (working) return workingBetween(input, from, to)
    const days = daysBetween(from, to)
    const span = days < 0 ? spanBetween(to, from) : spanBetween(from, to)
    return {
      summary: `from ${said(from)} to ${said(to)}: ${count(days, 'day')}; ${spanText(span)}${days < 0 ? ' earlier' : ''}`,
      detail: { from: about(from), to: about(to), days_in_all: days, ...span },
    }
  }
  if (has(input, 'add')) {
    if (working) return workingAfter(input, from)
    const typed = needed(input, 'add')
    const date = shiftDate(from, duration(typed))
    if (!date) throw tooFar()
    return {
      summary: `${said(from)} and ${typed}: ${said(date)}`,
      detail: { from: about(from), result: about(date), days_in_all: daysBetween(from, date) },
    }
  }
  if (working)
    throw wrong('working days need `to` or `add`', undefined, undefined, 'missing_argument')
  return { summary: `${said(from)}, ISO week ${weekNumber(from, 1)}`, detail: about(from) }
}
