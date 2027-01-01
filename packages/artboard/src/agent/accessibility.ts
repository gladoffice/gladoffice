// SPDX-License-Identifier: Apache-2.0
// What keeps readers who hear a presentation, or see little of it, from it
// (docs/spec/document-accessibility.md, Part D).
import { FILE_NAME_ALT, isFileName, namesColumns } from '@gladoffice/platform/accessibility'
import { allRuns, paragraphsText, textParagraphs } from '../text/runs'
import type { ArtboardDocument, CanvasElement, Page, TableElement } from '../types'
import { cellBoxes, cellText } from '../utils/table'
import { fillColor, flatten } from './critic-base'
import type { CriticIssue, FixOp } from './critic-types'

export const DECK_RULES = [
  'no_slide_title',
  'duplicate_title',
  'missing_alt_text',
  'table_header',
  'low_contrast',
  'reading_order',
] as const

export interface DeckFinding {
  rule: (typeof DECK_RULES)[number]
  /** 0-based */
  page: number
  /** the elements it is about; none: the slide */
  ids: string[]
  /** English, for the assistant and the CLI; the panel has its own words for each rule */
  message: string
  /** the text it stands on */
  text: string
  fix?: FixOp
}

/** the critic's checks that are the rule `low_contrast` */
export const CONTRAST_CHECKS: ReadonlySet<string> = new Set(['contrast', 'text-on-picture'])

const wordsOf = (el: CanvasElement) =>
  el.type === 'text' ? paragraphsText(textParagraphs(el)).replace(/\s+/g, ' ').trim() : ''

/** the slide's own elements, groups before what is in them; `inside` says whether to go in */
function own(page: Page, visit: (el: CanvasElement) => boolean): void {
  const walk = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.hidden || el.master || el.deco) continue
      if (visit(el) && el.type === 'group') walk(el.children)
    }
  }
  walk(page.elements)
}

const titleOf = (page: Page) => {
  let title: { id: string; text: string } | undefined
  own(page, (el) => {
    if (!title && (el.role === 'title' || (el.type === 'text' && el.placeholder === 'title'))) {
      const text = wordsOf(el)
      if (text) title = { id: el.id, text }
    }
    return true
  })
  return title
}

/** What is wrong with the alternative text: `alt` '' says that the element is decorative. */
function altProblem(el: CanvasElement): string | undefined {
  const told =
    el.type === 'image'
      ? !!el.src && !el.equation && el.generated?.kind !== 'qr'
      : el.type === 'chart' || (el.type === 'group' && !!el.diagram)
  if (!told) return undefined
  const { alt } = el as { alt?: string }
  if (alt === undefined)
    return `the ${el.type === 'group' ? 'diagram' : el.type} has no alternative text and is not marked as decorative`
  return isFileName(alt) ? FILE_NAME_ALT : undefined
}

/** Whether a table's first row names its columns and is not marked as header, as in Docs. */
function hasUnmarkedHeader(t: TableElement): boolean {
  if (t.firstRow || t.look?.header) return false
  const rows = t.rows.map((): { text: string; strong: boolean }[] => [])
  for (const box of cellBoxes(t)) {
    const el = cellText(t, box)
    const bold = allRuns(el).every((run) => (run.fontWeight ?? el.fontWeight) >= 600)
    rows[box.row]!.push({ text: wordsOf(el), strong: bold || !!fillColor(box.fill)?.a })
  }
  return namesColumns(rows)
}

/** what stands on every slide has no place among its texts */
const FRAME_ROLES: ReadonlySet<string> = new Set(['brand', 'footer', 'page-number'])

/** The first text that is read after one standing wholly below it in the same column; that the title
 * is read before a line above it is right. */
function readLate(page: Page, title: string | undefined) {
  const texts = flatten(page).filter(
    ({ el, turned }) =>
      el.type === 'text' &&
      !(el.master || el.deco || el.footer || turned || FRAME_ROLES.has(el.role ?? '')) &&
      !!wordsOf(el),
  )
  return texts.find(({ box: [x, y, w, h] }, i) =>
    texts
      .slice(0, i)
      .some(
        ({ el, box: [ox, oy, ow] }) =>
          el.id !== title &&
          y + h <= oy &&
          Math.min(x + w, ox + ow) - Math.max(x, ox) > Math.min(w, ow) / 2,
      ),
  )?.el
}

/** The findings of a presentation, slide by slide; `issues` are the critic's, for the contrast. */
export function checkDeck(
  doc: ArtboardDocument,
  issues: readonly CriticIssue[] = [],
): DeckFinding[] {
  const out: DeckFinding[] = []
  const titles = new Map<string, number>()
  doc.pages.forEach((page, index) => {
    if (page.hidden) return
    const add = (
      rule: DeckFinding['rule'],
      message: string,
      { ids = [] as string[], text = '', fix }: Partial<DeckFinding> = {},
    ) => out.push({ rule, page: index, ids, message, text, ...(fix ? { fix } : {}) })
    const title = titleOf(page)
    const key = title?.text.toLowerCase()
    const earlier = key === undefined ? undefined : titles.get(key)
    if (title && earlier !== undefined)
      add('duplicate_title', `the slide has the title of slide ${earlier + 1}`, {
        ids: [title.id],
        text: title.text,
      })
    else if (key !== undefined) titles.set(key, index)
    let empty = true
    own(page, (el) => {
      const whole = el.type === 'group' && (el.alt !== undefined || !!el.diagram)
      if (el.type === 'text' ? wordsOf(el) : el.type !== 'group' || whole) empty = false
      const problem = altProblem(el)
      if (problem) add('missing_alt_text', problem, { ids: [el.id], text: el.name ?? '' })
      if (el.type === 'table' && hasUnmarkedHeader(el))
        add('table_header', 'the first row names the columns and is not marked as header row', {
          ids: [el.id],
          text: wordsOf(cellText(el, cellBoxes(el)[0]!)),
          fix: { op: 'setTableStyle', id: el.id, header: true },
        })
      // a described group speaks for what is in it, and a diagram is one thing
      return !whole
    })
    if (!title && !empty) add('no_slide_title', 'the slide has no title')
    for (const issue of issues)
      if (issue.page === index && issue.severity !== 'info' && CONTRAST_CHECKS.has(issue.check))
        add('low_contrast', issue.message, { ids: issue.ids })
    const late = readLate(page, title?.id)
    if (late)
      add('reading_order', 'this text is read after one that stands below it', {
        ids: [late.id],
        text: wordsOf(late),
      })
  })
  return out
}
