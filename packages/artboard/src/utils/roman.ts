// SPDX-License-Identifier: Apache-2.0
import { toRoman } from '@gladoffice/i18n/numbering'

/** List and endnote labels continue past 3999 with additional thousands. */
export function romanNumeral(n: number): string {
  let thousands = ''
  while (n >= 4000) {
    thousands += 'm'
    n -= 1000
  }
  return n >= 1 ? thousands + toRoman(n) : ''
}
