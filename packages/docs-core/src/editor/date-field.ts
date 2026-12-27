// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The result of a DATE or TIME field, apart from the other field ops: Update Fields needs it
// with the page, they load on use (ai/more-op-catalog.ts).
import { writtenDate, writtenDateParts } from '@gladoffice/platform/region'
import { dateFieldResult } from './hf-text'

/** value of a `\x` switch: `\@ "yyyy"` → yyyy, `\* ROMAN` → ROMAN */
export function switchOf(args: string, letter: string): string | undefined {
  const m = new RegExp(`\\\\${letter === '*' ? '\\*' : letter}\\s*(?:"([^"]*)"|(\\S+))`).exec(args)
  return m ? (m[1] ?? m[2]) : undefined
}

const pad = (n: number, width: number) => String(n).padStart(width, '0')

const PICTURE = /yyyy|yy|MMMM|MMM|MM|M|dddd|ddd|dd|d|HH|H|hh|h|mm|m|ss|s|am\/pm|AM\/PM|'[^']*'/g

/** Word date-time picture (yyyy, MMMM, dddd, HH, h, am/pm, 'literal') → text, the names in `lang` */
export function formatFieldDate(date: Date, picture: string, lang?: string): string {
  const h12 = date.getHours() % 12 || 12
  // the whole text: Japanese has its month sign outside the month's part
  const alone = (month: 'long' | 'short') => writtenDate(date, { month }, lang)
  const name = (type: 'month' | 'weekday', options: Intl.DateTimeFormatOptions) =>
    writtenDateParts(date, options, lang).find((part) => part.type === type)!.value
  // beside a day some languages decline the month: `24 grudnia`, but `grudzień 2026`
  const month = name('month', {
    month: 'long',
    ...(/\bd\b|\bdd\b/.test(picture) && { day: 'numeric' }),
  })
  return picture.replace(PICTURE, (tok) => {
    switch (tok) {
      case 'yyyy':
        return String(date.getFullYear())
      case 'yy':
        return pad(date.getFullYear() % 100, 2)
      case 'MMMM':
        return /^\d/.test(month) ? alone('long') : month
      case 'MMM':
        return alone(/\D/.test(alone('short')) ? 'short' : 'long')
      case 'MM':
        return pad(date.getMonth() + 1, 2)
      case 'M':
        return String(date.getMonth() + 1)
      case 'dddd':
        return name('weekday', { weekday: 'long' })
      case 'ddd':
        return name('weekday', { weekday: 'short' })
      case 'dd':
        return pad(date.getDate(), 2)
      case 'd':
        return String(date.getDate())
      case 'HH':
        return pad(date.getHours(), 2)
      case 'H':
        return String(date.getHours())
      case 'hh':
        return pad(h12, 2)
      case 'h':
        return String(h12)
      case 'mm':
        return pad(date.getMinutes(), 2)
      case 'm':
        return String(date.getMinutes())
      case 'ss':
        return pad(date.getSeconds(), 2)
      case 's':
        return String(date.getSeconds())
      case 'am/pm':
        return date.getHours() < 12 ? 'am' : 'pm'
      case 'AM/PM':
        return date.getHours() < 12 ? 'AM' : 'PM'
      default:
        return tok.slice(1, -1)
    }
  })
}

/** letters that are codes of Word's we do not write (eras, Chinese digits: `ggge`, `EEEE`) or
 *  may be one, and the German and Dutch day and year (`TT.MM.JJJJ`, `jjjj`); any other letter that is no code is text, as the T of `yyyy-MM-ddTHH:mm` */
const UNKNOWN = /[abdeghmoprswy]|tt|jj/i

/** a DATE or TIME field's result, in its own picture (`\@`) where it has one; empty for a
 *  picture with a letter we do not know */
export function dateResult(type: string, args: string, now: Date, lang?: string): string {
  const picture = switchOf(args, '@')
  if (picture === undefined) return dateFieldResult(type, lang, now)
  return UNKNOWN.test(picture.replace(PICTURE, '')) ? '' : formatFieldDate(now, picture, lang)
}

/** Round-trip through the picture to check month and weekday names and reject rolled dates. */
export function readFieldDate(text: string, picture: string, lang: string): Date | undefined {
  const numbers = text.match(/\d+/g) ?? []
  const fields = picture.match(PICTURE)?.filter((t) => /^(yyyy|yy|MM?|dd?)$/.test(t)) ?? []
  const part = (letter: string) => Number(numbers[fields.findIndex((t) => t.startsWith(letter))])
  const written = part('y')
  // two digits as Windows reads them: 1950 to 2049
  const year = written + (!fields.includes('yy') ? 0 : written < 50 ? 2000 : 1900)
  const day = part('d')
  if (!(year >= 1000 && year <= 9999 && day >= 1 && day <= 31)) return
  const month = part('M')
  for (let m = 1; m <= 12; m++) {
    if (month && month !== m) continue
    const date = new Date(year, m - 1, day)
    if (formatFieldDate(date, picture, lang) === text) return date
  }
}
