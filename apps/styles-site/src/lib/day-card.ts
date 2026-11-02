// SPDX-License-Identifier: Apache-2.0
// The calendar's day card (docs/spec/styles-site.md, Today's style, The calendar): which day it
// shows, the occasions of that day, and the day in other calendars. Pure functions over the
// calendar data, so the tests call what ships.
import { createChineseLunar } from '../../../../packages/templates/src/calendars/chinese-lunar'
import { createHijri } from '../../../../packages/templates/src/calendars/hijri-umalqura'
import {
  createSolarTerms,
  type SolarTermsData,
} from '../../../../packages/templates/src/calendars/solar-terms'

/** [id, name in the page language, MMDD of a fixed date or ""] */
export type CalendarOccasion = [string, string, string]

/** a language's calendar data (`calendarData` and the occasions, lib/data.ts) */
export interface CalendarData {
  y0: number
  y1: number
  /** per movable occasion one entry per year from y0: "MMDD", "MMDD,MMDD" or "" */
  d: Record<string, string[]>
  o: CalendarOccasion[]
  /** the template thumbnails' address, `__ID__` for the template (the theme sheet names it) */
  tb?: string
  /** the conversion tables (packages/templates/occasions/calendars) */
  c?: {
    cn: Parameters<typeof createChineseLunar>[0]
    hj: Parameters<typeof createHijri>[0]
    st: SolarTermsData
  }
}

const pad = (n: number) => String(n).padStart(2, '0')
/** YYYY-MM-DD of a year, a month (0-11) and a day */
export const isoOf = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`
/** a YYYY-MM-DD as [year, month 1-12, day] */
export const partsOf = (iso: string) => iso.split('-').map(Number) as [number, number, number]

/** the occasions (indices into `data.o`) on a day, YYYY-MM-DD */
export function occasionsOn(data: CalendarData | undefined, iso: string): number[] {
  if (!data) return []
  const [y] = partsOf(iso)
  const key = iso.slice(5, 7) + iso.slice(8, 10)
  const out: number[] = []
  data.o.forEach((o, i) => {
    if (o[2] === key) out.push(i)
    else if (!o[2] && data.d[o[0]]?.[y - data.y0]?.split(',').includes(key)) out.push(i)
  })
  return out
}

/** the first date of an occasion in a year, YYYY-MM-DD or '' */
function firstDate(data: CalendarData | undefined, id: string, y: number): string {
  const row = data?.o.find((x) => x[0] === id)
  if (!row) return ''
  const md = row[2] || data!.d[id]?.[y - data!.y0]?.split(',')[0] || ''
  return md ? `${y}-${md.slice(0, 2)}-${md.slice(2)}` : ''
}

/** what the card needs of the occasion state (lib/occasion.svelte.ts) */
interface State {
  mode: 'today' | 'chosen' | 'none'
  current: { id: string } | null
  /** the day a chosen occasion was chosen from, or '' */
  date: string
  /** today, YYYY-MM-DD */
  day: string
}

/**
 * The card's day: today for today's template and in the default look; for a chosen occasion
 * the day it was chosen from, else (a choice from an address) its first date in today's year.
 */
export function cardDay(state: State, data: CalendarData | undefined): string {
  if (state.mode !== 'chosen' || !state.current) return state.day
  return state.date || firstDate(data, state.current.id, partsOf(state.day)[0]) || state.day
}

/** "Show this occasion's month": only when a template is in use and another month is shown */
export const showMonth = (state: State, day: string, year: number, month: number) =>
  !!state.current && (partsOf(day)[0] !== year || partsOf(day)[1] !== month + 1)

/** the strings of the card's rows (lib/strings.ts, `dayStrings`) */
export interface DayStrings {
  chinese: string
  lunar: string
  lunarLeap: string
  solarTerm: string
  islamic: string
  hebrew: string
  persian: string
  indian: string
  japanese: string
  /** the 24 solar terms, Minor Cold (xiaohan) first */
  terms: string[]
}

/** Chinese numerals for a lunar month (zheng, two … ten, dong, la) and day (chu-yi … sanshi) */
const DIGITS = '一二三四五六七八九十'
const zhMonth = (m: number, tw: boolean) =>
  m === 1 ? '正' : m === 11 ? '冬' : m === 12 ? (tw ? '臘' : '腊') : DIGITS[m - 1]!
const zhDay = (d: number) =>
  d <= 10
    ? `初${DIGITS[d - 1]}`
    : d < 20
      ? `十${DIGITS[d - 11]}`
      : d === 20
        ? '二十'
        : d < 30
          ? `廿${DIGITS[d - 21]}`
          : '三十'

/** a Chinese lunar date in the page language: Chinese numerals in Chinese, digits elsewhere */
function lunarText(
  lang: string,
  s: Pick<DayStrings, 'lunar' | 'lunarLeap'>,
  month: number,
  leap: boolean,
  day: number,
): string {
  const zh = lang.startsWith('zh')
  const values: Record<string, string> = zh
    ? { month: zhMonth(month, lang === 'zh-TW'), day: zhDay(day) }
    : { month: month.toLocaleString(lang), day: day.toLocaleString(lang) }
  let text = (leap ? s.lunarLeap : s.lunar).replace(/\{(\w+)\}/g, (_, k: string) => values[k]!)
  // zh-TW is generated from zh, which writes the simplified leap character
  if (lang === 'zh-TW') text = text.replace('闰', '閏')
  return text
}

/**
 * a date in an Intl calendar, without its era (the row's label names the calendar), its month
 * by name: where the language numbers the month (Chinese, Japanese and Korean do for the
 * Hebrew, Persian and Indian calendars), the English month name stands in its place
 */
function intlDate(lang: string, calendar: string, date: Date): string {
  try {
    const opts = { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' } as const
    const parts = new Intl.DateTimeFormat(`${lang}-u-ca-${calendar}`, opts)
      .formatToParts(date)
      .filter((p) => p.type !== 'era')
    const month = parts.find((p) => p.type === 'month')
    if (month && /\d/.test(month.value)) {
      const name = new Intl.DateTimeFormat(`en-u-ca-${calendar}`, {
        month: 'long',
        timeZone: 'UTC',
      })
        .formatToParts(date)
        .find((p) => p.type === 'month')?.value
      if (name && !/\d/.test(name)) {
        const at = parts.indexOf(month)
        parts[at] = { type: 'month', value: ` ${name} ` }
        // the month's own counter word (Chinese and Japanese yue, Korean wol) goes with its number
        const next = parts[at + 1]
        if (next?.type === 'literal' && /^[月월]/.test(next.value))
          parts[at + 1] = { ...next, value: next.value.slice(1) }
      }
    }
    return parts
      .map((p) => p.value)
      .join('')
      .replace(/\s{2,}/g, ' ')
      .replace(/^[\s,]+|[\s,]+$/g, '')
  } catch {
    return ''
  }
}

/** the Umm al-Qura date of our table, its month named by Intl when Intl agrees with the table */
function islamicText(lang: string, date: Date, h: { year: number; month: number; day: number }) {
  try {
    const parts = new Intl.DateTimeFormat(`${lang}-u-ca-islamic-umalqura`, {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      timeZone: 'UTC',
      numberingSystem: 'latn',
    }).formatToParts(date)
    const n = (type: string) => Number(parts.find((p) => p.type === type)?.value)
    if (n('year') === h.year && n('month') === h.month && n('day') === h.day)
      return intlDate(lang, 'islamic-umalqura', date)
  } catch {
    // no Intl calendar: the numbers alone
  }
  return `${h.day}.${h.month}.${h.year}`
}

/** the conversion tables, decoded once per page */
let decoded:
  | {
      key: unknown
      cn: ReturnType<typeof createChineseLunar>
      hj: ReturnType<typeof createHijri>
      st: ReturnType<typeof createSolarTerms>
    }
  | undefined
function tables(c: NonNullable<CalendarData['c']>) {
  if (decoded?.key !== c)
    decoded = {
      key: c,
      cn: createChineseLunar(c.cn),
      hj: createHijri(c.hj),
      st: createSolarTerms(c.st),
    }
  return decoded
}

interface DayRow {
  label: string
  value: string
}

/**
 * The card's day in other calendars, as labelled rows: the Chinese lunisolar date and the solar
 * term (our tables), the Umm al-Qura date (our table, 1937-2077 only), the Hebrew, Persian and
 * Indian national dates (Intl), and in Japanese the Japanese era year.
 */
export function dayRows(
  iso: string,
  lang: string,
  s: DayStrings,
  c: CalendarData['c'] | undefined,
): DayRow[] {
  const [y, m, d] = partsOf(iso)
  const date = new Date(Date.UTC(y, m - 1, d))
  const rows: DayRow[] = []
  const t = c && tables(c)
  const lunar = t?.cn.toLunar(y, m, d)
  if (lunar)
    rows.push({ label: s.chinese, value: lunarText(lang, s, lunar.month, lunar.leap, lunar.day) })
  const term = t ? t.st.termOf(y, m, d) : -1
  if (term >= 0 && s.terms[term]) rows.push({ label: s.solarTerm, value: s.terms[term] })
  const hijri = t?.hj.toHijri(y, m, d)
  if (hijri) rows.push({ label: s.islamic, value: islamicText(lang, date, hijri) })
  for (const [label, calendar] of [
    [s.hebrew, 'hebrew'],
    [s.persian, 'persian'],
    [s.indian, 'indian'],
  ] as const) {
    const value = intlDate(lang, calendar, date)
    if (value) rows.push({ label, value })
  }
  if (lang === 'ja') {
    try {
      const era = new Intl.DateTimeFormat('ja-u-ca-japanese', {
        era: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(date)
      rows.push({ label: s.japanese, value: era })
    } catch {
      // no Japanese calendar in this browser
    }
  }
  return rows
}
