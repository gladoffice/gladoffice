// SPDX-License-Identifier: Apache-2.0
// Slide number and date fields (docs/spec/editors.md): what such a box shows on a page.
import { writtenDate } from '@gladoffice/platform/region'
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

/** PowerPoint's date formats that are not the short date (`datetime1`) */
const DATE_STYLES: Record<string, Intl.DateTimeFormatOptions> = {
  datetime2: { dateStyle: 'full' },
  datetime3: { dateStyle: 'long' },
  datetime4: { dateStyle: 'long' },
  datetime5: { day: '2-digit', month: 'short', year: '2-digit' },
  datetime6: { month: 'long', year: '2-digit' },
  datetime7: { month: 'short', year: '2-digit' },
}

/** PowerPoint's time formats keep their clock, seconds and date components. */
function dateField(type = ''): string {
  if (!/^datetime(?:8|9|1[0-3])$/.test(type)) return writtenDate(new Date(), DATE_STYLES[type])
  const withDate = type === 'datetime8' || type === 'datetime9'
  const seconds = type === 'datetime9' || type === 'datetime11' || type === 'datetime13'
  const twelveHour = withDate || type === 'datetime12' || type === 'datetime13'
  return writtenDate(new Date(), {
    ...(withDate ? { year: 'numeric', month: 'numeric', day: 'numeric' } : {}),
    hour: twelveHour ? 'numeric' : '2-digit',
    minute: '2-digit',
    ...(seconds ? { second: '2-digit' } : {}),
    ...(twelveHour ? { hour12: true } : { hourCycle: 'h23' }),
  })
}

/** today's date as an updating date field shows it, in the Region's format */
export function today(date = new Date()): string {
  return writtenDate(date)
}
