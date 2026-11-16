// SPDX-License-Identifier: Apache-2.0
/**
 * Numbers written as Roman numerals or letters, for list markers (the design editor), note
 * marks, page numbers and SEQ fields (Docs). Decimal digits for anything a scheme cannot
 * write, so a number read from a file never builds an unbounded string.
 */

const ROMAN: ReadonlyArray<readonly [number, string]> = [
  [1000, 'm'],
  [900, 'cm'],
  [500, 'd'],
  [400, 'cd'],
  [100, 'c'],
  [90, 'xc'],
  [50, 'l'],
  [40, 'xl'],
  [10, 'x'],
  [9, 'ix'],
  [5, 'v'],
  [4, 'iv'],
  [1, 'i'],
]

/** the largest number the repeated-letter scheme writes (z twenty times) */
const MAX_LETTER_REPEATS = 20

/** Lowercase Roman numeral of `n` (rounded down); outside 1 to 3999 the number in digits. */
export function toRoman(n: number): string {
  if (!Number.isFinite(n) || n < 1 || n >= 4000)
    return String(Number.isFinite(n) ? Math.floor(n) : n)
  let rest = Math.floor(n)
  let out = ''
  for (const [value, glyph] of ROMAN) {
    while (rest >= value) {
      out += glyph
      rest -= value
    }
  }
  return out
}

/**
 * a … z, aa, bb … zz, aaa (Word's list and note letters, PowerPoint's alphabetic
 * numbering); below 1 or past twenty repeats the number in digits.
 */
export function toRepeatedLetters(n: number): string {
  if (!Number.isFinite(n) || n < 1) return String(n)
  const floored = Math.floor(n)
  if (floored > 26 * MAX_LETTER_REPEATS) return String(floored)
  return String.fromCharCode(97 + ((floored - 1) % 26)).repeat(Math.floor((floored - 1) / 26) + 1)
}

/** A … Z, AA, AB … AZ, BA (base 26 with no zero, like spreadsheet columns); empty below 1. */
export function toBase26Letters(n: number): string {
  if (!Number.isFinite(n)) return ''
  let out = ''
  let rest = Math.floor(n)
  while (rest > 0) {
    rest -= 1
    out = String.fromCharCode(65 + (rest % 26)) + out
    rest = Math.floor(rest / 26)
  }
  return out
}
