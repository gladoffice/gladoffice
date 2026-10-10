// SPDX-License-Identifier: Apache-2.0
// Header and Footer (docs/spec/editors.md, Header and Footer): the date, footer text and
// slide number boxes at PowerPoint's bottom row.
import type { ArtboardDocument, Page, TextElement } from '../types'
import { createText } from '../utils/factory'

export interface FooterOptions {
  date: false | { auto: true } | { auto: false; text: string }
  number: boolean
  footer: false | string
  /** Don't show on title slide */
  notOnTitle: boolean
}

/** a page made from a title layout (a subtitle placeholder) */
const isTitle = (doc: ArtboardDocument, page: Page) =>
  page.layout === 'title-slide' ||
  page.elements.some((e) => e.type === 'text' && e.placeholder === 'subtitle') ||
  !!doc.layouts?.find((l) => l.id === page.layout)?.placeholders.some((p) => p.role === 'subtitle')

/** what a page shows now, as the dialog's starting point */
export function footerOf(page: Page): FooterOptions {
  const box = (kind: TextElement['footer']) =>
    page.elements.find((e): e is TextElement => e.type === 'text' && e.footer === kind)
  const date = box('date')
  const text = box('text')
  return {
    date: date
      ? date.field === 'date'
        ? { auto: true }
        : { auto: false, text: date.text }
      : false,
    number: !!box('number'),
    footer: text ? text.text : false,
    notOnTitle: false,
  }
}

/** Apply (to `pages`) the Header and Footer boxes (mutates the pages) */
export function applyFooter(doc: ArtboardDocument, pages: Page[], o: FooterOptions): void {
  const k = doc.width / 1920
  const size = Math.round(24 * k)
  const y = Math.round(doc.height - 70 * k)
  const h = Math.round(size * 1.4)
  const w = Math.round(doc.width * 0.3)
  for (const page of pages) {
    page.elements = page.elements.filter((e) => !(e.type === 'text' && e.footer))
    if (o.notOnTitle && isTitle(doc, page)) continue
    const box = (
      footer: TextElement['footer'],
      x: number,
      align: TextElement['align'],
      text: string,
    ) => ({
      ...createText({ text, fontSize: size, align, x, y, width: w, height: h, color: '#7f7f7f' }),
      footer,
      autoHeight: false,
    })
    if (o.date) {
      const el: TextElement = box(
        'date',
        Math.round(80 * k),
        'left',
        o.date.auto ? '' : o.date.text,
      )
      if (o.date.auto) el.field = 'date'
      page.elements.push(el)
    }
    if (o.footer !== false)
      page.elements.push(box('text', Math.round((doc.width - w) / 2), 'center', o.footer))
    if (o.number) {
      const el: TextElement = box('number', Math.round(doc.width - w - 80 * k), 'right', '#')
      el.field = 'slide-number'
      page.elements.push(el)
    }
  }
}
