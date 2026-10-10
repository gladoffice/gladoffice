// SPDX-License-Identifier: Apache-2.0
// Bullets and numbering (docs/spec/editors.md, Bullets and numbering): a list item's marker.
import type { NumberStyle, TextElement } from '../types'

export const BULLETS = ['•', '○', '■', '□', '◆', '➢', '✓', '–']
export const NUMBER_STYLES: NumberStyle[] = [
  'arabicPeriod',
  'arabicParenR',
  'alphaLcPeriod',
  'alphaUcPeriod',
  'alphaLcParenR',
  'romanLcPeriod',
  'romanUcPeriod',
]

const roman = (n: number): string => {
  const table: [number, string][] = [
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
  let out = ''
  for (const [v, s] of table)
    while (n >= v) {
      out += s
      n -= v
    }
  return out
}
/** a, b, … z, aa, bb (PowerPoint's alphabetic numbering repeats the letter) */
const alpha = (n: number): string => {
  const letter = String.fromCharCode(97 + ((n - 1) % 26))
  return letter.repeat(Math.floor((n - 1) / 26) + 1)
}

/** the number `n` (1-based) in a numbering style */
export function formatNumber(n: number, style: NumberStyle = 'arabicPeriod'): string {
  switch (style) {
    case 'arabicParenR':
      return `${n})`
    case 'alphaLcPeriod':
      return `${alpha(n)}.`
    case 'alphaUcPeriod':
      return `${alpha(n).toUpperCase()}.`
    case 'alphaLcParenR':
      return `${alpha(n)})`
    case 'romanLcPeriod':
      return `${roman(n)}.`
    case 'romanUcPeriod':
      return `${roman(n).toUpperCase()}.`
    default:
      return `${n}.`
  }
}

/** the marker of the `item`th list item (1-based) of a box */
export function listMarker(el: TextElement, item: number): string {
  if (el.listStyle === 'bullet') return el.bulletChar ?? '•'
  if (el.listStyle === 'number')
    return formatNumber(item + (el.numberStart ?? 1) - 1, el.numberStyle)
  return ''
}

/** the marker's own look: its colour and size */
export function markerCss(el: TextElement): string {
  return [
    el.bulletColor && `color:${el.bulletColor}`,
    el.bulletSize && el.bulletSize !== 100 && `font-size:${el.bulletSize}%`,
  ]
    .filter(Boolean)
    .join(';')
}
