// SPDX-License-Identifier: Apache-2.0
// Public holidays of a country or region, or of one of its states (docs/spec/holidays.md). The
// data is one file each in ./data, made by tools/holidays.mjs; whoever calls this reads the file.
import { isoParts } from '@gladoffice/i18n/calendar'

/** English, Chinese, Traditional Chinese ('' as the Chinese), the country's language ('' or none) */
type Names = [en: string, zh: string, traditional?: string, local?: string]
/** `[name, flags, first year, years, month*100+day …]`: one day for all the years, or one each */
type Row = number[]
type ByYear = Record<string, number[]>
/** `[from this day on, the days of the weekend]`, 0 Sunday … 6 Saturday */
type Weekends = [string, number[]][]

interface Part {
  /** the state's code in the data, such as `NSW` */
  id: string
  name: Names
  names: Names[]
  /** its holidays beside the country's */
  add: Row[]
  /** the country's it does not have: `[name, first year, years, days …]` */
  del: Row[]
  /** the country's names in the state's own language, by their number */
  local?: Record<string, string>
  work?: ByYear
  weekend?: Weekends
  complete?: [number, number]
}

export interface HolidayFile {
  code: string
  /** the language of the local names; English where there is none */
  lang?: string
  /** the day the data was made: a later day that hangs on a sighting is approximate */
  asOf: string
  years: [number, number]
  /** where not every holiday is known for all `years` */
  complete?: [number, number]
  /** the last year whose days off and make-up working days the government has announced */
  announced?: number
  weekend: Weekends
  names: Names[]
  days: Row[]
  /** weekend days that are worked, by year */
  work?: ByYear
  /** what the country's own list stands for, where that is a part of it */
  base?: Names
  /** the states have holidays of their own, which the data leaves out */
  regional?: true
  parts?: Part[]
}

export interface Holiday {
  /** ISO date */
  date: string
  names: Names
  /** the day off in place of a holiday on a weekend */
  substitute: boolean
  /** a working day swapped for one on a weekend, to join a holiday and the weekend */
  bridge: boolean
  /** by the sighting of the moon or a yearly almanac: may come a day earlier or later */
  approximate: boolean
}

export interface HolidayCalendar {
  code: string
  lang: string
  years: [number, number]
  complete: [number, number]
  /** the days off of a year in their order; none outside `years` */
  holidays(year: number): readonly Holiday[]
  /** the weekend days of a year that are worked */
  worked(year: number): readonly string[]
  /** the days of the weekend on a date, 0 Sunday … 6 Saturday */
  weekend(date: string): readonly number[]
}

const two = (n: number) => String(n).padStart(2, '0')
const isoOf = (year: number, day: number) =>
  `${String(year).padStart(4, '0')}-${two(Math.floor(day / 100))}-${two(day % 100)}`

/** the day of a row's tail in a year, if it has one */
function dayIn(year: number, [first, years, ...days]: number[]): number | undefined {
  const at = year - first!
  return at >= 0 && at < years! ? (days.length === 1 ? days[0] : days[at]) : undefined
}

/** The holidays of a file, or of its state `part`; an unknown state gives the country's. */
export function holidayCalendar(file: HolidayFile, part?: string): HolidayCalendar {
  const state = file.parts?.find(({ id }) => id === part)
  const weekends = state?.weekend ?? file.weekend
  const work = state?.work ?? file.work
  const read = new Map<number, Holiday[]>()
  const worked = new Map<number, string[]>()

  function of(year: number): Holiday[] {
    const gone = new Set(state?.del.map(([name, ...tail]) => `${name} ${dayIn(year, tail)}`) ?? [])
    const out: Holiday[] = []
    const add = (rows: readonly Row[], names: readonly Names[], own: boolean) => {
      for (const [name, flags, ...tail] of rows) {
        const day = dayIn(year, tail)
        if (day === undefined || (!own && gone.has(`${name} ${day}`))) continue
        const [en, zh, traditional, local] = names[name!]!
        out.push({
          date: isoOf(year, day),
          names: [en, zh, traditional, (!own && state?.local?.[name!]) || local],
          substitute: !!(flags! & 1),
          bridge: !!(flags! & 2),
          approximate: !!(flags! & 4),
        })
      }
    }
    add(file.days, file.names, false)
    if (state) add(state.add, state.names, true)
    return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  }

  return {
    code: file.code,
    lang: file.lang ?? 'en',
    years: file.years,
    complete: state?.complete ?? file.complete ?? file.years,
    holidays(year) {
      let list = read.get(year)
      if (!list) read.set(year, (list = of(year)))
      return list
    },
    worked(year) {
      let list = worked.get(year)
      if (!list) worked.set(year, (list = work?.[year]?.map((day) => isoOf(year, day)) ?? []))
      return list
    },
    weekend(date) {
      let days = weekends[0]![1]
      for (const [from, later] of weekends) if (from <= date) days = later
      return days
    },
  }
}

const base = (lang: string) => lang.split('-')[0]

/**
 * A holiday's name for a reader of `lang`: in English and Chinese theirs, else the local one,
 * with the other name worth showing beside it: the local one, or the English one of a local name
 * the reader may not know.
 */
export function holidayName(
  [en, zh, traditional, local]: Names,
  lang: string,
  localLang: string,
): { name: string; lang: string; beside?: { name: string; lang: string } } {
  const ours =
    lang === 'zh-TW' ? traditional || zh : lang === 'zh' ? zh : lang === 'en' ? en : undefined
  const own = local ? { name: local, lang: localLang } : undefined
  if (ours)
    return {
      name: ours,
      lang,
      ...(own && own.name !== ours && base(localLang) !== base(lang) ? { beside: own } : {}),
    }
  const english = { name: en, lang: 'en' }
  if (!own) return english
  return base(localLang) === base(lang) || own.name === en ? own : { ...own, beside: english }
}

/** The states of a file, by their names in `lang`. */
export function holidayParts(file: HolidayFile, lang: string): { value: string; label: string }[] {
  return (file.parts ?? [])
    .map(({ id, name }) => ({ value: id, label: partName(name, lang) }))
    .sort((a, b) => a.label.localeCompare(b.label, lang))
}

/** A state's name, or that of the part a country's own list stands for. */
export const partName = ([en, zh, traditional]: Names, lang: string): string =>
  lang === 'zh-TW' ? traditional || zh : lang === 'zh' ? zh : en

/** What a day is where the calendar holds: worked, a day of the weekend or off for a holiday. */
export function dayKind(
  calendar: HolidayCalendar,
  date: string,
  weekday: number,
): 'work' | 'made-up' | 'weekend' | 'holiday' {
  const { year } = isoParts(date)!
  if (calendar.worked(year).includes(date)) return 'made-up'
  if (calendar.weekend(date).includes(weekday)) return 'weekend'
  return calendar.holidays(year).some((holiday) => holiday.date === date) ? 'holiday' : 'work'
}
