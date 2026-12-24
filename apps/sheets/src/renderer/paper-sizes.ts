// SPDX-License-Identifier: Apache-2.0
import { paperForRegion, region } from '@gladoffice/platform/region'
import type { StringKey } from './i18n/locale'

/** Page Layout › Size: OOXML paperSize codes and their names (ISO sizes need no translation). */
export const PAPER_SIZES = [
  [1, 'appPaperLetter'],
  [5, 'appPaperLegal'],
  [3, 'appPaperTabloid'],
  [7, 'appPaperExecutive'],
  [8, 'A3'],
  [9, 'A4'],
  [11, 'A5'],
] as const

/** The paper of a sheet that names none (docs/spec/shell.md, Region): Letter or A4. */
export const regionPaperSize = (): number => (paperForRegion(region()) === 'Letter' ? 1 : 9)

/** A paper size's name in the app language; the code itself when the menu lacks it. */
export function paperName(code: number, translate: (key: StringKey) => string): string {
  const name = PAPER_SIZES.find(([candidate]) => candidate === code)?.[1]
  if (name === undefined) return String(code)
  return name.startsWith('app') ? translate(name as StringKey) : name
}
