// SPDX-License-Identifier: MIT
/**
 * The occasion vocabulary (docs/spec/template-semantics.md, Occasions): the days of the year a
 * template can be made for (`occasions/occasions.json`), their names and search terms per
 * language (`occasions/i18n/<lang>.json`, as for looks), and the date of a fixed-date occasion
 * as each language writes it, from the runtime's locale data (never translated).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { namesOf } from './style-names.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const occasionsDir = join(here, '..', 'occasions')

/** `{ id, kind, date | rule + dates, en, zh, humorous? }` rows */
export function readOccasions(dir = occasionsDir) {
  const file = join(dir, 'occasions.json')
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []
}

/**
 * `src/occasion-calendar.json`: what the library's order needs of each occasion, its tier,
 * fixed date, length and regions (template-semantics.md, Importance and the library's order)
 * @param {string} root the package folder
 */
export function writeOccasionCalendar(root, rows = readOccasions()) {
  const calendar = Object.fromEntries(
    rows.map(({ id, tier, date, days, regions, regionDates }) => [
      id,
      { tier, date, days, regions, regionDates },
    ]),
  )
  writeFileSync(join(root, 'src', 'occasion-calendar.json'), `${JSON.stringify(calendar)}\n`)
}

/** language → occasion id → [name, …search terms]; en and zh names come from the vocabulary */
export function readOccasionNames(dir = occasionsDir) {
  return namesOf(readOccasions(dir), dir)
}

// bidirectional marks some locales put around numbers
const MARKS = /[‎‏؜]/g

/**
 * A fixed date (`MM-DD`) as `lang` writes it: `MM-DD`, then the locale's numeric, short and
 * long month-day forms in the Gregorian calendar, with native and Latin digits, lower case,
 * without a trailing full stop as well.
 */
export function occasionDateTerms(date, lang) {
  const [m, d] = date.split('-').map(Number)
  // 2024 is a leap year: 29 February exists
  const day = new Date(Date.UTC(2024, m - 1, d))
  const terms = new Set([date])
  for (const locale of [`${lang}-u-ca-gregory`, `${lang}-u-ca-gregory-nu-latn`])
    for (const month of /** @type {const} */ (['numeric', 'short', 'long'])) {
      const text = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', month, day: 'numeric' })
        .format(day)
        .replace(MARKS, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase()
      terms.add(text)
      terms.add(text.replace(/\.$/, ''))
    }
  // English: the day first too (25 December), as in British English
  if (lang === 'en') for (const t of occasionDateTerms(date, 'en-GB')) terms.add(t)
  return [...terms].filter(Boolean)
}
