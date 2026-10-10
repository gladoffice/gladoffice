// SPDX-License-Identifier: Apache-2.0
// Slide number and date fields (docs/spec/editors.md): what such a box shows on a page.
import type { TextElement } from '../types'

/** a slide number box as it shows on page `n`: its text is the number, in its first run's look */
export function withPageNumber(el: TextElement, n: number | undefined): TextElement {
  if (el.field !== 'slide-number' && el.field !== 'date') return el
  const text = el.field === 'date' ? today() : n === undefined ? '#' : String(n)
  const first = el.paragraphs?.[0]
  const run = first?.runs[0]
  return {
    ...el,
    text,
    ...(first && run ? { paragraphs: [{ ...first, runs: [{ ...run, text }] }] } : {}),
  }
}

/** today's date as an updating date field shows it, in the reader's own format */
export function today(date = new Date()): string {
  return date.toLocaleDateString()
}
