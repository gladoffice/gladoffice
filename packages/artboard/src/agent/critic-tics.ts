// SPDX-License-Identifier: Apache-2.0
/**
 * `design_check`'s `tic` check (docs/spec/agent-editors.md, Design critic): the habits that make
 * a page look machine-made, as the design guide's section 7 names them. The idea comes from
 * huashu-design (github.com/alchaincyf/huashu-design, MIT); no text or code of it is used.
 */
import { resolveStyle, textParagraphs } from '../text/runs'
import type { ArtboardDocument, TextElement } from '../types'
import {
  flatten,
  HEADING_ROLES,
  push,
  quote,
  type Ctx,
  type Item,
  type TextInfo,
} from './critic-base'

/** what the user may have written or asked for is not the design's habit */
const UNLESS = 'keep it only where the user wrote or asked for it'

/** small capitals above a heading that are something else */
const NO_KICKER = new Set(['nav', 'brand', 'page-number', 'date', 'time', 'footer', 'cta', 'legal'])

const isCapitals = (el: TextElement) => {
  const text = el.text.trim()
  if (text.length > 40 || !/\p{Lu}|\p{Ll}/u.test(text)) return false
  return el.textTransform === 'uppercase' || !/\p{Ll}/u.test(text)
}

/** the page's first label right above a heading: the role, or a short line of capitals */
function kicker(items: Item[]): Item | undefined {
  const texts = items.filter((it) => it.el.type === 'text' && it.el.text?.trim() && !it.chrome)
  const headings = texts.filter((it) => HEADING_ROLES.has(it.el.role ?? ''))
  return texts.find((it) => {
    const el = it.el as TextElement
    if (el.role !== 'eyebrow' && (NO_KICKER.has(el.role ?? '') || !isCapitals(el))) return false
    const [x, y, w, h] = it.box
    return headings.some(({ el: below, box: b }) => {
      const size = (below as TextElement).fontSize
      const gap = b[1] - (y + h)
      return (
        size >= 1.6 * el.fontSize &&
        gap > -0.5 * el.fontSize &&
        gap < size &&
        Math.min(x + w, b[0] + b[2]) > Math.max(x, b[0])
      )
    })
  })
}

/** Each page's label over a heading, where it is the document's habit: on three pages or more, and half of them. */
export function kickerHabit(doc: ArtboardDocument): Map<string, Item> | undefined {
  const byPage = new Map<string, Item>()
  for (const page of doc.pages) {
    const found = kicker(flatten(page))
    if (found) byPage.set(page.id, found)
  }
  return byPage.size >= 3 && byPage.size * 2 >= doc.pages.length ? byPage : undefined
}

/** the part of a line drawn in another colour than most of it, up to two fifths of its letters */
function recoloured(el: TextElement): string | undefined {
  for (const p of textParagraphs(el)) {
    const byColour = new Map<string, { text: string; letters: number }>()
    let all = 0
    for (const run of p.runs) {
      const letters = run.text.replace(/[^\p{L}\p{N}]/gu, '').length
      if (!letters) continue
      // a link has its own colour
      if (run.href) return undefined
      const colour = resolveStyle(el, run).color.toLowerCase()
      const entry = byColour.get(colour) ?? { text: '', letters: 0 }
      byColour.set(colour, { text: entry.text + run.text, letters: entry.letters + letters })
      all += letters
    }
    if (byColour.size !== 2) continue
    const [least] = [...byColour.values()].sort((a, b) => a.letters - b.letters)
    if (least!.letters <= 0.4 * all) return least!.text
  }
  return undefined
}

/** small print and a line of when, where or who strings its facts together everywhere */
const PLAIN_FACTS = new Set(['footer', 'legal', 'contact', 'date', 'time', 'attribution'])
const DOT_CHAIN = /\S\s+[·•∙]\s+\S.*\s[·•∙]\s+\S/u
const ENDS_IN_ARROW = /[\p{L}\p{N}]\s*[→➔➜➝⟶↗›»]\s*$/u

/** One text's habits. */
export function checkTextTics(c: Ctx, t: TextInfo): void {
  const { el } = t
  const tic = (message: string, fix: string) =>
    push(c, {
      check: 'tic',
      severity: 'info',
      ids: [el.id],
      box: t.ink,
      message,
      fix: `${fix}; ${UNLESS}`,
    })
  const word = HEADING_ROLES.has(el.role ?? '') ? recoloured(el) : undefined
  if (word)
    tic(
      `"${quote(word)}" is recoloured inside its heading`,
      'set the heading in one colour; stress a word by weight, italic or size',
    )
  if (!PLAIN_FACTS.has(el.role ?? '') && el.text.split('\n').some((line) => DOT_CHAIN.test(line)))
    tic(
      'a chain of middle dots strings facts together',
      'give each fact its own line or column, or write a sentence',
    )
  if (el.role === 'cta' && ENDS_IN_ARROW.test(el.text))
    tic('an arrow ends the button', 'let the button name its action, without the arrow')
}

/** The page's label over a heading, where the whole document has the habit. */
export function checkKickers(c: Ctx, habit: Map<string, Item>): void {
  const it = habit.get(c.page.id)
  if (it)
    push(c, {
      check: 'tic',
      severity: 'info',
      ids: [it.el.id],
      box: it.box,
      message: `a small label over the heading, on ${habit.size} of ${c.doc.pages.length} pages`,
      fix: `remove it, or say what it says in the heading or the body; ${UNLESS}`,
    })
}
