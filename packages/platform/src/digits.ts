// SPDX-License-Identifier: Apache-2.0
import { regionLocale } from './region'

/** The zeros of the digit sets a user of the interface languages may type: ASCII,
 *  Arabic-Indic, Persian, Devanagari, Thai and full-width. */
const ZEROS = [0x30, 0x660, 0x6f0, 0x966, 0xe50, 0xff10]

/** `text` with the digits of another script as 0 to 9. */
export function asciiDigits(text: string): string {
  return text.replace(/\p{Nd}/gu, (c) => {
    const code = c.codePointAt(0)!
    const zero = ZEROS.find((z) => code >= z && code <= z + 9)
    return zero === undefined ? c : String(code - zero)
  })
}

/** Signs and decimal marks of full-width and Arabic typing, as their ASCII ones. */
const MARKS: Record<string, string> = {
  '．': '.',
  '，': ',',
  '٫': '.',
  '−': '-',
  '－': '-',
  '＋': '+',
}

/** Thousands as `1,920` and `1,20,000` write them; `0,500` groups nothing. */
const GROUPED = /^\s*[+-]?[1-9]\d{0,2}(?:,\d{2,3})*,\d{3}(?![\d,])/

/**
 * The number a typed text starts with, in any script's digits and with a point or a comma as
 * the decimal mark, and the text after it (a unit); null when it starts with none. Commas in
 * the places of thousands group where the Region groups with a comma (docs/spec/shell.md).
 */
export function typedNumber(text: string): { value: number; rest: string } | null {
  const ascii = asciiDigits(text)
    .replace(/[．，٫−－＋]/g, (c) => MARKS[c]!)
    .replace(GROUPED, (number) =>
      (1234567).toLocaleString(regionLocale()).includes(',') ? number.replaceAll(',', '') : number,
    )
  // an exponent only with its digits, so the `e` of `1em` stays the unit's
  const m = /^\s*([+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:e[+-]?\d+)?)\s*(.*?)\s*$/i.exec(ascii)
  const value = m ? Number(m[1]!.replace(',', '.')) : NaN
  return Number.isFinite(value) ? { value, rest: m![2]! } : null
}
