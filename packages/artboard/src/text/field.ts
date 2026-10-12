// SPDX-License-Identifier: Apache-2.0
// Slide number and date fields (docs/spec/editors.md): what such a box shows on a page.
import type { TextElement } from '../types'

/** a slide number box as it shows on page `n`: its text is the number, in its first run's look */
export function withPageNumber(el: TextElement, n: number | undefined): TextElement {
  if (el.field !== 'slide-number' && el.field !== 'date') return el
  const text = el.field === 'date' ? dateField(el.fieldType) : n === undefined ? '#' : String(n)
  const first = el.paragraphs?.[0]
  const run = first?.runs[0]
  return {
    ...el,
    text,
    ...(first && run ? { paragraphs: [{ ...first, runs: [{ ...run, text }] }] } : {}),
  }
}

/** PowerPoint's time formats keep their clock, seconds and date components. */
function dateField(type: string | undefined): string {
  if (!type || !/^datetime(?:8|9|1[0-3])$/.test(type)) return today()
  const withDate = type === 'datetime8' || type === 'datetime9'
  const seconds = type === 'datetime9' || type === 'datetime11' || type === 'datetime13'
  const twelveHour = withDate || type === 'datetime12' || type === 'datetime13'
  return new Date().toLocaleString(undefined, {
    ...(withDate ? { year: 'numeric', month: 'numeric', day: 'numeric' } : {}),
    hour: twelveHour ? 'numeric' : '2-digit',
    minute: '2-digit',
    ...(seconds ? { second: '2-digit' } : {}),
    ...(twelveHour ? { hour12: true } : { hourCycle: 'h23' }),
  })
}

/** today's date as an updating date field shows it, in the reader's own format */
export function today(date = new Date()): string {
  return date.toLocaleDateString()
}
