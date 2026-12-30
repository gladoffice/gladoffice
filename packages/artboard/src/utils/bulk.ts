// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import { MERGE_FIELD as FIELD } from '@gladoffice/platform/text'
import type { CanvasElement, Page } from '../types'
import { forEachElement } from './pages'
import { clonePageWithNewIds } from './resize'
import { replaceText } from '../text/runs'

/**
 * Bulk create: a page containing {{Field}} placeholders is duplicated once per
 * data row with the placeholders filled in — certificates, name badges,
 * invitations, price cards…
 */

/** Parse CSV / TSV (RFC 4180 quoting; delimiter auto-detected). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '')
  const firstLine = src.split(/\r?\n/, 1)[0] ?? ''
  const delimiter = [',', ';', '\t'].reduce((best, d) =>
    firstLine.split(d).length > firstLine.split(best).length ? d : best,
  )
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"'
          i++
        } else quoted = false
      } else cell += ch
    } else if (ch === '"' && cell === '') {
      quoted = true
    } else if (ch === delimiter) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length) {
    row.push(cell)
    rows.push(row)
  }
  // drop fully empty lines, trim cells
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ''))
}

/** Occurrences per field, including the second copy of styled text in its runs. */
export function pageFieldCounts(page: Page, ignoreCase = false): Map<string, number> {
  const counts = new Map<string, number>()
  const countText = (text: string) => {
    for (const match of text.matchAll(FIELD)) {
      const field = ignoreCase ? match[1].toLowerCase() : match[1]
      counts.set(field, (counts.get(field) ?? 0) + 1)
    }
  }
  forEachElement(page, (el) => {
    if (el.type !== 'text') return
    countText(el.text)
    for (const paragraph of el.paragraphs ?? [])
      for (const run of paragraph.runs) countText(run.text)
  })
  return counts
}

/** Field names referenced by {{…}} placeholders on a page, in reading order. */
export function pageFields(page: Page): string[] {
  return [...pageFieldCounts(page).keys()]
}

/** Fill {{Field}} placeholders; unknown fields are left untouched. */
export function fillFields(text: string, values: Record<string, string>): string {
  return text.replace(FIELD, (whole, name: string) => {
    const key = Object.keys(values).find((k) => k.toLowerCase() === name.toLowerCase())
    return key !== undefined ? values[key] : whole
  })
}

/** One filled copy of `page` per record. */
export function bulkPages(page: Page, records: Record<string, string>[]): Page[] {
  return records.map((values) => {
    const copy = clonePageWithNewIds(page)
    const visit = (els: CanvasElement[]) => {
      for (const el of els) {
        if (el.type === 'text') replaceText(el, (text) => fillFields(text, values))
        else if (el.type === 'group') visit(el.children)
      }
    }
    visit(copy.elements)
    return copy
  })
}

/** Header row + data rows → records keyed by header. */
export function toRecords(rows: string[][]): {
  headers: string[]
  records: Record<string, string>[]
} {
  const [headers = [], ...data] = rows
  return {
    headers,
    records: data.map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? '']))),
  }
}

/** Bulk create is offered in a design or deck, never on a website or app (editors.md, Design) */
export const canBulk = (kind: string): boolean => kind !== 'site' && kind !== 'app'

/** the page toolbar shows Bulk create only once the page has {{fields}}; else File has it */
export const bulkButtonShown = (kind: string, page: Page): boolean =>
  canBulk(kind) && pageFields(page).length > 0
