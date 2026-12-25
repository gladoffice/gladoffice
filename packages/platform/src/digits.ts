// SPDX-License-Identifier: Apache-2.0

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

/**
 * The number a typed text starts with, in any script's digits and with a point or a comma as
 * the decimal mark, and the text after it (a unit); null when it starts with none.
 */
export function typedNumber(text: string): { value: number; rest: string } | null {
  const ascii = asciiDigits(text).replace(/[．，٫−－＋]/g, (c) => MARKS[c]!)
  // an exponent only with its digits, so the `e` of `1em` stays the unit's
  const m = /^\s*([+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:e[+-]?\d+)?)\s*(.*?)\s*$/i.exec(ascii)
  const value = m ? Number(m[1]!.replace(',', '.')) : NaN
  return Number.isFinite(value) ? { value, rest: m![2]! } : null
}
