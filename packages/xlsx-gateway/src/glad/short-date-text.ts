// SPDX-License-Identifier: Apache-2.0
import { getSystemShortDate } from '../shared/short-date'

/** A date text with its year last (`24.12.2026`, `3/4/2026`) with the year first, read in the
 *  Region's order of day and month; any other text as it is. */
export function yearFirst(text: string): string {
  const match = /^\s*(\d{1,2})([./-])(\d{1,2})\2(\d{4})(?!\d)/.exec(text)
  if (!match) return text
  const [, first, , second, year] = match
  const [day, month] = getSystemShortDate().startsWith('d') ? [first, second] : [second, first]
  return Number(day) >= 1 && Number(day) <= 31 ? `${year}/${month}/${day}` : text
}
