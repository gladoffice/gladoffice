// SPDX-License-Identifier: Apache-2.0
// Header and Footer (docs/spec/editors.md, Header and Footer): the date, footer text and
// slide number boxes at PowerPoint's bottom row.
import type { ArtboardDocument, Page, TextElement } from '../types'
import { layoutsOf } from '../layouts/layouts'
import { sameTree } from '../store/same-tree'
import { contrastRatio, luminance, mixColors, parseColor } from '../utils/color'
import { createText } from '../utils/factory'
import { themeOf } from '../utils/theme'

export interface FooterOptions {
  date: false | { auto: true } | { auto: false; text: string }
  number: boolean
  footer: false | string
  /** Don't show on title slide */
  notOnTitle: boolean
}

/**
 * A page on a title layout: one with a subtitle, or named as the export names it. A template's
 * page is on no layout yet; the export puts it on the one of its role (masters/derive.ts).
 */
function isTitle(doc: ArtboardDocument, page: Page): boolean {
  if (page.layout === 'title-slide') return true
  if (page.elements.some((e) => e.type === 'text' && e.placeholder === 'subtitle')) return true
  const layout = layoutsOf(doc).find((l) => l.id === page.layout)
  if (!layout) return page.role === 'title'
  return layout.name === 'Title Slide' || layout.placeholders.some((p) => p.role === 'subtitle')
}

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

/** PowerPoint's grey; on a plain dark colour the theme's text colour that shows there, softened */
function footerColor(doc: ArtboardDocument, page: Page): string {
  const ground = page.background
  if (typeof ground !== 'string' || page.backgroundImage) return '#7f7f7f'
  if (!parseColor(ground)?.a || luminance(ground) >= 0.5) return '#7f7f7f'
  const { dk1, lt1 } = themeOf(doc).colors
  const text = contrastRatio(dk1, ground) > contrastRatio(lt1, ground) ? dk1 : lt1
  return mixColors(text, ground, 0.3)
}

/** A box in PowerPoint's footer row: on the left, in the middle or on the right. */
function footerBox(doc: ArtboardDocument, page: Page, place: TextElement['align'], text: string) {
  const k = doc.width / 1920
  const fontSize = Math.round(24 * k)
  const width = Math.round(doc.width * 0.3)
  const x =
    place === 'left'
      ? Math.round(80 * k)
      : place === 'center'
        ? Math.round((doc.width - width) / 2)
        : Math.round(doc.width - width - 80 * k)
  return createText({
    text,
    fontSize,
    align: place,
    x,
    y: Math.round(doc.height - 70 * k),
    width,
    height: Math.round(fontSize * 1.4),
    color: footerColor(doc, page),
    autoHeight: false,
  })
}

/** The slide number at the footer row's right (Header and Footer, and Text › Slide number). */
export function slideNumberBox(doc: ArtboardDocument, page: Page): TextElement {
  return { ...footerBox(doc, page, 'right', '#'), field: 'slide-number' }
}

/** Apply (to `pages`) the Header and Footer boxes (mutates the pages) */
export function applyFooter(doc: ArtboardDocument, pages: Page[], o: FooterOptions): void {
  for (const page of pages) {
    const hide = o.notOnTitle && isTitle(doc, page)
    const was = footerOf(page)
    const keep = {
      date: sameTree(was.date, o.date),
      text: was.footer === o.footer,
      number: was.number === o.number,
    }
    if (!hide && keep.date && keep.text && keep.number) continue
    page.elements = page.elements.filter(
      (e) => e.type !== 'text' || !e.footer || (!hide && keep[e.footer]),
    )
    if (hide) continue
    if (!keep.date && o.date) {
      const el: TextElement = {
        ...footerBox(doc, page, 'left', o.date.auto ? '' : o.date.text),
        footer: 'date',
      }
      if (o.date.auto) el.field = 'date'
      page.elements.push(el)
    }
    if (!keep.text && o.footer !== false)
      page.elements.push({ ...footerBox(doc, page, 'center', o.footer), footer: 'text' })
    if (!keep.number && o.number)
      page.elements.push({ ...slideNumberBox(doc, page), footer: 'number' })
  }
}
