// SPDX-License-Identifier: Apache-2.0
// How long what stands on a page takes to read (docs/spec/video.md, Presentations as videos).
import type { CanvasElement } from '../types'

/** the time to look at something before its words, and the longest a page waits to be read, ms */
export const LOOK = 1500
export const LONGEST = 12_000
/** what a viewer reads in a second: words, or characters where a word is one or two of them */
const WORDS = 4
const CJK = 7
const IDEOGRAPH = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/gu
/** a chart or a drawing, ms */
export const FIGURE = 2000

/** ms `text` takes to read */
export function textTime(text: string): number {
  const signs = text.match(IDEOGRAPH)?.length ?? 0
  const words = text.replace(IDEOGRAPH, ' ').split(/\s+/).filter(Boolean).length
  return (signs / CJK + words / WORDS) * 1000
}

/** ms an element's own words, or its chart, take to read; a group's children count on their own */
export function elementTime(el: CanvasElement): number {
  if (el.type === 'text') return el.footer || el.field ? 0 : textTime(el.text)
  if (el.type === 'table')
    return textTime(el.rows.flatMap((row) => row.cells.map((cell) => cell.text)).join(' '))
  return el.type === 'chart' ? FIGURE : 0
}
