// SPDX-License-Identifier: Apache-2.0
// Find and Replace (docs/spec/editors.md, Find and Replace): every text of the document,
// text boxes, grouped text and table cells, in page order.
import { composedText, JOINED_CHAR } from '@gladoffice/platform/composed-text'
import { replaceRange } from '../text/runs'
import type { ArtboardDocument, CanvasElement, TextElement } from '../types'
import { cellBoxes, cellId, cellText, editCellText, setCellText } from '../utils/table'

interface FindOptions {
  matchCase?: boolean
  wholeWords?: boolean
}

export interface Match {
  page: number
  /** the text element, or a table cell's id (`cellId`) */
  id: string
  start: number
  end: number
}

/** the search as a regular expression, or null for an empty one */
function findPattern(query: string, o: FindOptions = {}): RegExp | null {
  if (!query) return null
  const body = query.normalize('NFC').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(
    o.wholeWords ? `(?<!${JOINED_CHAR.source})${body}(?!${JOINED_CHAR.source})` : body,
    `gu${o.matchCase ? '' : 'i'}`,
  )
}

/** the places in `text`, first to last, where it matches however its accents are stored */
function placesOf(text: string, pattern: RegExp): { start: number; end: number }[] {
  const whole = composedText(text)
  return [...whole.text.matchAll(pattern)].flatMap(
    (m) => whole.range(m.index, m.index + m[0].length) ?? [],
  )
}

/** each searchable text of a page's elements, with the id a match points at; `shown`: without
 * the nodes a diagram's collapsed branches hide */
export function texts(
  els: CanvasElement[],
  shown = false,
): { id: string; el: TextElement; writeBack?: () => void }[] {
  return els.flatMap((el) => {
    if (el.type === 'text') return [{ id: el.id, el }]
    if (el.type === 'group')
      return texts(shown && el.diagram ? el.children.filter((c) => !c.hidden) : el.children, shown)
    if (el.type === 'table')
      return cellBoxes(el).map((b) => {
        const text = cellText(el, b)
        return { id: text.id, el: text, writeBack: () => setCellText(el, b.row, b.col, text) }
      })
    return []
  })
}

/** every match in the document, page by page and top to bottom of each page's list */
export function findMatches(doc: ArtboardDocument, query: string, o: FindOptions = {}): Match[] {
  const pattern = findPattern(query, o)
  if (!pattern) return []
  return doc.pages.flatMap((page, i) =>
    texts(page.elements, true).flatMap(({ id, el }) =>
      placesOf(el.text, pattern).map((place) => ({ page: i, id, ...place })),
    ),
  )
}

/** change one text (a text element or a cell) wherever it sits in the page */
export function editText(els: CanvasElement[], id: string, fn: (el: TextElement) => void): boolean {
  for (const el of els) {
    if (el.type === 'text' && el.id === id) {
      fn(el)
      return true
    }
    if (el.type === 'group' && editText(el.children, id, fn)) return true
    if (el.type === 'table')
      for (const b of cellBoxes(el))
        if (cellId(el.id, b.row, b.col) === id) return editCellText(el, b.row, b.col, fn)
  }
  return false
}

/** Replace one match (mutates `doc`); false when the text no longer has it there. */
export function replaceMatch(
  doc: ArtboardDocument,
  match: Match,
  query: string,
  replacement: string,
  o: FindOptions = {},
): boolean {
  const pattern = findPattern(query, o)
  const page = doc.pages[match.page]
  if (!pattern || !page) return false
  let done = false
  editText(page.elements, match.id, (el) => {
    if (!placesOf(el.text, pattern).some(({ start }) => start === match.start)) return
    replaceRange(el, match.start, match.end, replacement)
    done = true
  })
  return done
}

/** Replace All (mutates `doc`): how many were replaced. */
export function replaceAll(
  doc: ArtboardDocument,
  query: string,
  replacement: string,
  o: FindOptions = {},
): number {
  const pattern = findPattern(query, o)
  if (!pattern) return 0
  let count = 0
  doc.pages.forEach((page) => {
    for (const { el, writeBack } of texts(page.elements, true)) {
      const found = placesOf(el.text, pattern)
      if (!found.length) continue
      count += found.length
      // last first, so the earlier offsets still hold; each keeps its run's style
      for (const { start, end } of found.reverse()) replaceRange(el, start, end, replacement)
      writeBack?.()
    }
  })
  return count
}

/**
 * After Replace: the index in `after` (the matches now) of the first match past the
 * replaced one, `before[at]`, whose new text is `length` long; wraps to the first, -1
 * when none is left. The replacement itself can match again ("cat" to "cats").
 */
export function nextAfterReplace(
  before: Match[],
  at: number,
  after: Match[],
  length: number,
): number {
  const m = before[at]
  if (!m || !after.length) return -1
  // the matches before this one are unchanged, so the list is the same up to `at`
  let i = at
  while (
    after[i] &&
    after[i]!.page === m.page &&
    after[i]!.id === m.id &&
    after[i]!.start < m.start + length
  )
    i++
  return i < after.length ? i : 0
}
