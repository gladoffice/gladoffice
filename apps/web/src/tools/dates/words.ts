// SPDX-License-Identifier: Apache-2.0
// Dates and lengths of time as the parts of Dates write them.
import { joinList } from '@gladoffice/i18n'
import type { Span } from '@gladoffice/tools-core/dates'
import { currentLang } from '../../i18n/runtime.svelte'
import { t } from './strings'

const formats = new Map<string, Intl.DateTimeFormat>()

const styles = {
  full: { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' },
  short: { weekday: 'short', day: 'numeric', month: 'short' },
  initial: { weekday: 'narrow' },
} as const

function formatOf(style: keyof typeof styles): Intl.DateTimeFormat {
  const lang = currentLang()
  const key = `${lang} ${style}`
  let format = formats.get(key)
  if (!format) {
    format = new Intl.DateTimeFormat(lang, {
      calendar: 'gregory',
      timeZone: 'UTC',
      ...styles[style],
    })
    formats.set(key, format)
  }
  return format
}
const utc = (date: string) => new Date(`${date}T00:00:00Z`)

/** An ISO date in words, always of the Gregorian calendar: "Friday, January 1, 2027" */
export const dateText = (date: string): string => formatOf('full').format(utc(date))

export const weekdayInitial = (date: string): string => formatOf('initial').format(utc(date))

/** One day or several without the year: "Fri, Jan 1", "Sat, Feb 6 – Mon, Feb 8" */
export const rangeText = (from: string, to: string): string =>
  formatOf('short').formatRange(utc(from), utc(to))

/** "1 year, 2 months, 5 days", without the parts that are none */
export function spanText({ years, months, days }: Span): string {
  const parts = [
    years && t('years', { n: years }),
    months && t('months', { n: months }),
    (days || (!years && !months)) && t('days', { n: days }),
  ]
  return joinList(
    parts.filter((part) => typeof part === 'string'),
    currentLang(),
  )
}

/** "4 weeks, 3 days" */
export function weeksText(days: number): string {
  const rest = days % 7
  return joinList(
    [t('weeks', { n: Math.floor(days / 7) }), ...(rest ? [t('days', { n: rest })] : [])],
    currentLang(),
  )
}

/** "Weekend: Saturday, Sunday" (0 Sunday … 6 Saturday) */
export function weekendText(days: readonly number[]): string {
  const names = new Intl.DateTimeFormat(currentLang(), { weekday: 'long', timeZone: 'UTC' })
  // from Monday on; 2023-01-01 was a Sunday
  const ordered = days.map((day) => day || 7).sort((a, b) => a - b)
  return t('weekend', {
    days: joinList(
      ordered.map((day) => names.format(Date.UTC(2023, 0, 1 + day))),
      currentLang(),
    ),
  })
}

export const dateFieldLabels = () => ({
  choose: t('chooseDate'),
  previousMonth: t('previousMonth'),
  nextMonth: t('nextMonth'),
})
