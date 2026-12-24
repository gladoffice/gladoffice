// SPDX-License-Identifier: Apache-2.0
import { getSystemShortDate } from '../shared/short-date'

/** A date text with its year last (`24.12.2026`, `3/4/2026`) with the year first, read in the
 *  Region's order of day and month; any other text as it is. */
export function yearFirst(text: string): string {
  const match = /^\s*(\d{1,2})([./-])(\d{1,2})\2(\d{4}|\d\d)(?!\.?\d)/.exec(text)
  const order = getSystemShortDate()
  if (!match || (match[4]!.length === 2 && order.startsWith('y'))) return text
  const [, first, , second, year] = match
  const [day, month] = order.startsWith('d') ? [first, second] : [second, first]
  // Excel's window: 00 to 29 are 2000 to 2029
  const century = year!.length === 4 ? '' : Number(year) < 30 ? '20' : '19'
  return Number(day) >= 1 && Number(day) <= 31 ? `${century}${year}/${month}/${day}` : text
}
