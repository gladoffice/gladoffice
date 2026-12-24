// SPDX-License-Identifier: Apache-2.0
// The numbers of the chart tables, read and shown as Settings › Region writes them
// (docs/spec/shell.md, Settings › Region). Sheets reads its cells with region-number.ts alone.
import { asciiDigits } from '@gladoffice/i18n/digits'
import { region } from './region'
import {
  readAmount,
  readNumber,
  regionLocale,
  regionMarks,
  type RegionMarks,
} from './region-number'

let current: { code: string; marks: RegionMarks } | undefined

function marks(): RegionMarks {
  const code = region()
  if (current?.code !== code) current = { code, marks: regionMarks(regionLocale(code)) }
  return current.marks
}

/** A typed or pasted number, in any script's digits; null for every other text. */
export function readTypedNumber(text: string): number | null {
  const own = marks()
  const shown: Record<string, string> = { '٫': own.decimal, '٬': own.group, '．': '.', '，': ',' }
  const plain = asciiDigits(text)
    .replace(/[\u061c\u200e\u200f]/g, '')
    .replace(/[٫٬．，]/g, (c) => shown[c]!)
    .replace(/[−－]/g, '-')
    .replace(/＋/g, '+')
    .trim()
  // digits alone (`007`) are a number in every region; Sheets leaves them to the grid's reader
  if (/^[+-]?\d+$/.test(plain)) return Number(plain)
  return (readAmount(plain, own) ?? readNumber(plain, true, own))?.v ?? null
}

/** A number for a field `readTypedNumber` reads back. */
export const typedNumberText = (value: number): string =>
  String(value).replace('.', marks().decimal)
