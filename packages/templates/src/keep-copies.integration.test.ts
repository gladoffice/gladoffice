// SPDX-License-Identifier: MIT
// Text copies (shadows, outlines) in real templates when content is kept
// (docs/spec/template-semantics.md, Keeping content, Text copies).
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { keepContent } from '@gladoffice/artboard/keep/apply'
import { textCopies } from '@gladoffice/artboard/keep/copies'
import { estimateMeasurer } from '@gladoffice/artboard/keep/fit'
import type { CanvasElement, Page, Template, TextElement } from '@gladoffice/artboard/types'
import { docFromTemplate } from '@gladoffice/artboard/utils/factory'
import { copyPages } from '@gladoffice/artboard/utils/resize'
import { readTemplates } from '../scripts/build-library.mjs'

const templatesDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'templates')
const load = (id: string) =>
  JSON.parse(readFileSync(join(templatesDir, `${id}.json`), 'utf8')) as Template

const GRAND = 'announcement-local1000-grand-opening-risograph-two-g20577'
const WINE = 'flyer-local1000-natural-wine-tasting-g20804'

interface Placed {
  el: TextElement
  x: number
  y: number
}

/** every text of a page at page coordinates */
function texts(page: Page): Placed[] {
  const out: Placed[] = []
  const walk = (els: CanvasElement[], ox: number, oy: number) => {
    for (const el of els) {
      if (el.type === 'text') out.push({ el, x: ox + el.x, y: oy + el.y })
      if (el.type === 'group') walk(el.children, ox + el.x, oy + el.y)
    }
  }
  walk(page.elements, 0, 0)
  return out
}

const words = (t: TextElement) => t.text.replace(/\s+/g, ' ').trim()

/** the template's first page laid out at another template's size, as keeping content does */
const laid = (t: Template, to: Template) => copyPages(t, { width: to.width, height: to.height })[0]!

/** a document of the template whose words are the user's own (an id without a print) */
function own(t: Template) {
  const doc = docFromTemplate(t)
  for (const page of doc.pages) for (const { el } of texts(page)) el.id = el.id.slice(0, 10)
  return doc
}

/** the texts with these words and their offsets from the first of them (in page order) */
function layers(page: Page, w: string) {
  const found = texts(page).filter((t) => words(t.el) === w)
  return found.map((t) => [t.x - found[0]!.x, t.y - found[0]!.y])
}

/** "Shoot" echoes across its page in steps of a tenth of it: a design, not a shadow */
const ECHOES = new Set(
  ['word', 'word-2', 'word-3'].map((id) => `presentation-what-the-guide-says-g42021 p5 ${id}`),
)

describe('text copies in real templates', () => {
  it("a template's title shadows follow the user's title", () => {
    const grand = load(GRAND)
    const wine = load(WINE)
    // the wine flyer's title and its shadow in the grand-opening design
    const onGrand = keepContent(own(wine), grand, {
      measurer: estimateMeasurer,
      spill: true,
    })
    expect(onGrand.added).toBe(0)
    const p = onGrand.pages[0]!
    expect(texts(p).some((t) => /GRAND/.test(t.el.text))).toBe(false)
    expect(layers(p, 'Skin Contact')).toEqual(layers(laid(grand, wine), 'GRAND OPENING'))
    expect(layers(p, 'Skin Contact')).toHaveLength(3)
    // and the other way round
    const onWine = keepContent(own(grand), wine, {
      measurer: estimateMeasurer,
      spill: true,
    })
    // the flyer has fewer slots: what has none goes to a new page, but not the copies
    const spilt = onWine.pages.slice(1).flatMap((page) => texts(page).map((t) => t.el.text))
    expect(spilt.join('\n')).not.toMatch(/GRAND/)
    const q = onWine.pages[0]!
    expect(texts(q).some((t) => /Skin/.test(t.el.text))).toBe(false)
    expect(layers(q, 'GRAND OPENING')).toEqual(layers(laid(wine, grand), 'Skin Contact'))
    expect(layers(q, 'GRAND OPENING')).toHaveLength(2)
  })

  it('every text copy in the templates has an original', () => {
    // a looser test than the rule: a text without a role that covers at least half of a
    // text with a role and the same words
    const area = (a: Placed) => a.el.width * a.el.height
    const inter = (a: Placed, b: Placed) =>
      Math.max(0, Math.min(a.x + a.el.width, b.x + b.el.width) - Math.max(a.x, b.x)) *
      Math.max(0, Math.min(a.y + a.el.height, b.y + b.el.height) - Math.max(a.y, b.y))
    let copies = 0
    const missed: string[] = []
    for (const t of readTemplates() as unknown as Template[]) {
      t.pages.forEach((page, i) => {
        const all = texts(page).filter((p) => !p.el.hidden && /[\p{L}\p{N}]/u.test(p.el.text))
        const found = textCopies(page, { width: t.width, height: t.height })
        for (const c of all) {
          if (c.el.role || c.el.placeholder) continue
          const original = all.find(
            (o) =>
              (o.el.role || o.el.placeholder) &&
              words(o.el) === words(c.el) &&
              inter(o, c) >= 0.5 * Math.min(area(o), area(c)),
          )
          if (!original) continue
          const name = `${t.id} p${i + 1} ${c.el.id}`
          if (ECHOES.has(name)) continue
          copies++
          if (!found.has(c.el)) missed.push(name)
        }
      })
    }
    expect(missed).toEqual([])
    expect(copies).toBeGreaterThan(0)
  }, 120_000) // reads every template in the catalogue: under machine load 30 s is not enough
})
