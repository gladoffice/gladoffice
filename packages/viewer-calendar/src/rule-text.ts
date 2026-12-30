// SPDX-License-Identifier: Apache-2.0
/** A repeat rule as a sentence in the reader's language ("Every 2 weeks on Monday"). */
import { format, normalizeLang } from '@gladoffice/i18n'
import type { Rule } from './ics'
import type { Strings } from './i18n'

const ORDINALS: Record<number, keyof Strings> = {
  1: 'ordinal1',
  2: 'ordinal2',
  3: 'ordinal3',
  4: 'ordinal4',
  5: 'ordinal5',
  [-1]: 'ordinalLast',
  [-2]: 'ordinalSecondLast',
}

const FREQ_KEY = {
  DAILY: 'ruleDaily',
  WEEKLY: 'ruleWeekly',
  MONTHLY: 'ruleMonthly',
  YEARLY: 'ruleYearly',
} as const

export function describeRule(rule: Rule, strings: Strings, lang: string): string {
  const position = rule.position && ORDINALS[rule.position]
  if (
    (rule.firstOnly && !position) ||
    (rule.byDay.length && rule.byMonthDay.length) ||
    (rule.count && rule.untilShown) ||
    rule.byDay.some((d) => d.n && !ORDINALS[d.n])
  )
    return rule.raw
  const code = normalizeLang(lang)
  const t = (key: keyof Strings, params: Record<string, string | number>) =>
    format(strings[key], params, code)
  const list = (items: string[]) => new Intl.ListFormat(lang, { type: 'conjunction' }).format(items)
  const weekdayName = (day: number) =>
    new Intl.DateTimeFormat(lang, { weekday: 'long', timeZone: 'UTC' }).format(
      Date.UTC(2023, 0, 1 + day),
    )
  const monthName = (month: number) =>
    new Intl.DateTimeFormat(lang, { month: 'long', timeZone: 'UTC' }).format(
      Date.UTC(2023, month - 1, 1),
    )

  let text = t(FREQ_KEY[rule.freq], { n: rule.interval })
  if (rule.byMonth.length)
    text = t('ruleInMonths', { rule: text, months: list(rule.byMonth.map(monthName)) })
  if (position) {
    const names = rule.byDay.map((d) => weekdayName(d.day))
    const weekday =
      names.length === 1
        ? names[0]!
        : '(' + new Intl.ListFormat(lang, { type: 'disjunction' }).format(names) + ')'
    text = t('ruleOn', { rule: text, days: t('nthWeekday', { nth: strings[position], weekday }) })
  } else if (rule.byDay.length) {
    const days = rule.byDay.map(({ n, day }) => {
      if (!n) return weekdayName(day)
      const ordinal = ORDINALS[n]
      return t('nthWeekday', {
        nth: strings[ordinal!],
        weekday: weekdayName(day),
      })
    })
    text = t('ruleOn', { rule: text, days: list(days) })
  } else if (rule.byMonthDay.length)
    text = t('ruleOnDay', { rule: text, days: list(rule.byMonthDay.map(String)) })
  if (rule.count) text = t('ruleCount', { rule: text, n: rule.count })
  else if (rule.untilShown)
    text = t('ruleUntil', {
      rule: text,
      date: new Intl.DateTimeFormat(lang, {
        dateStyle: 'full',
        ...(rule.untilShown.utc ? { timeZone: 'UTC' } : {}),
      }).format(rule.untilShown.date),
    })
  return text
}
