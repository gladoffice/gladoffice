// SPDX-License-Identifier: Apache-2.0
// Slide Master view (docs/spec/editors.md, Slide Master view): the master and its layouts
// as pages, and what closing the view does to the slides.
import {
  inheritLayoutText,
  applyLayout,
  asPlaceholder,
  layoutsOf,
  placeholderBox,
  promptOf,
} from '../layouts/layouts'
import type {
  ArtboardDocument,
  CanvasElement,
  MasterPage,
  Page,
  SlideLayout,
  TextElement,
} from '../types'
import { contrastRatio, firstColour } from '../utils/color'
import { cloneElement } from '../utils/factory'

const isPlaceholder = (el: CanvasElement): el is TextElement =>
  el.type === 'text' && !!el.placeholder

/**
 * the master and a page per layout, made from `layouts` for a deck that has none; the ids
 * are the same each time (`glad-master`, `glad-layout-<layout id>`), so a read and a later
 * edit of the agent name the same boxes (docs/spec/agent-editors.md, Slide masters and layouts)
 */
export function mastersOf(doc: ArtboardDocument): MasterPage[] {
  if (doc.masters?.length) return doc.masters
  const layouts = layoutsOf(doc)
  const titleContent =
    layouts.find((l) => l.id === 'title-content' || /title and content/i.test(l.name)) ?? layouts[0]
  const page = (id: string, placeholders: SlideLayout['placeholders']): Page => ({
    id: `${id}-page`,
    background: '#ffffff',
    elements: placeholders.map((ph, k) => {
      const el = placeholderBox(ph)
      el.id = `${id}-${k}`
      el.text = promptOf(ph.role)
      return el
    }),
  })
  return [
    {
      id: 'glad-master',
      name: 'Slide Master',
      kind: 'master',
      page: page('glad-master', titleContent?.placeholders ?? []),
    },
    ...layouts.map((l): MasterPage => ({
      id: `glad-layout-${l.id}`,
      name: l.name,
      kind: 'layout',
      layout: l.id,
      page: page(`glad-layout-${l.id}`, l.placeholders),
    })),
  ]
}

/** a layout page's placeholders as the `SlideLayout` new slides and Change Layout use */
export function layoutOfPage(mp: MasterPage): SlideLayout {
  return {
    id: mp.layout ?? mp.id,
    name: mp.name,
    // a hidden box is not a new slide's
    placeholders: mp.page.elements
      .filter(isPlaceholder)
      .filter((el) => !el.hidden)
      .map((el) =>
        asPlaceholder(
          {
            role: el.placeholder!,
            x: el.x,
            y: el.y,
            width: el.width,
            height: el.height,
            fontSize: el.fontSize,
            ...(el.fontWeight !== 400 ? { fontWeight: el.fontWeight } : {}),
            ...(el.align !== 'left' ? { align: el.align } : {}),
            ...(el.verticalAlign && el.verticalAlign !== 'top'
              ? { verticalAlign: el.verticalAlign }
              : {}),
          },
          el,
        ),
      ),
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** what a layout's placeholder gives its slides */
const placement = (b: TextElement | undefined) =>
  b && [b.x, b.y, b.width, b.height, b.fontSize, b.fontWeight, b.align, b.verticalAlign]

/** text styles a placeholder passes down (font size and weight go with its placement) */
type Inherited = 'fontFamily' | 'color' | 'italic' | 'fontSize' | 'fontWeight'

/**
 * A placeholder takes its parent's new text style where it still had the parent's old
 * one (it was inherited, not set), runs included; a value of its own stays.
 */
function inherit(
  child: TextElement,
  was: TextElement | undefined,
  now: TextElement | undefined,
  keys: Inherited[],
): void {
  if (!was || !now) return
  for (const key of keys) {
    if (same(was[key], now[key])) continue
    if (same(child[key], was[key])) Object.assign(child, { [key]: now[key] })
    for (const p of child.paragraphs ?? [])
      for (const r of p.runs as Array<Partial<Record<Inherited, unknown>>>)
        if (key in r && same(r[key], was[key])) r[key] = now[key]
  }
}

/** a page's background: its fill and its picture */
const backdrop = (page: Page) => ({
  background: page.background,
  backgroundImage: page.backgroundImage,
})

/** the background a slide of a layout inherits: the layout's own, else the master's */
function inheritedBackground(masters: MasterPage[], layout: string | undefined) {
  const lp = masters.find((m) => m.kind === 'layout' && m.layout === layout)
  const from = lp?.ownBackground ? lp : masters.find((m) => m.kind === 'master')
  return from && backdrop(from.page)
}

/** gives `page` the fill and picture of `from` (copies) */
function setBackdrop(page: Page, from: ReturnType<typeof backdrop>): void {
  const copy = JSON.parse(JSON.stringify(from)) as ReturnType<typeof backdrop>
  page.background = copy.background
  if (copy.backgroundImage) page.backgroundImage = copy.backgroundImage
  else delete page.backgroundImage
}

/** whether `page` shows the background a slide on `layout` inherits */
export function onLayoutBackground(doc: ArtboardDocument, page: Page, layout = page.layout) {
  const known = doc.masters?.some((m) => m.kind === 'layout' && m.layout === layout)
  return !!known && same(backdrop(page), inheritedBackground(doc.masters!, layout))
}

/**
 * New Slide after `from`: the plain colour of that slide where it has one of its own (a deck
 * on a coloured ground goes on with it), else the background the layout inherits.
 */
export function newBackground(
  doc: ArtboardDocument,
  page: Page,
  from: Page,
  layout: string | undefined,
): void {
  const plain = typeof from.background === 'string'
  if (plain) page.background = from.background
  if (!layout || !doc.masters?.some((m) => m.kind === 'layout' && m.layout === layout)) return
  // under a picture the colour is only what shows until it loads
  if (plain && !from.backgroundImage && !onLayoutBackground(doc, from)) return
  setBackdrop(page, inheritedBackground(doc.masters, layout)!)
}

/** the shapes a master or layout draws on its slides (not its placeholders, nor its date
 * and slide-number boxes, which a slide shows only in boxes of its own) */
export const graphics = (mp: MasterPage | undefined) =>
  mp
    ? mp.page.elements.filter(
        (el) => !el.hidden && !(el.type === 'text' && (el.placeholder || el.field)),
      )
    : []

/** the master's shapes (unless the layout hides them), then the layout's own */
export const layoutGraphics = (masters: MasterPage[], lp: MasterPage | undefined) => [
  ...(lp?.hidesMaster ? [] : graphics(masters.find((m) => m.kind === 'master'))),
  ...graphics(lp),
]

/**
 * The background graphics a slide on `layout` shows, as its own `master` copies (new ids)
 * for New Slide and Change Layout: those a slide on that layout shows (what the import
 * gave it, docs/spec/pptx-mapping.md), else the shapes of the master and of the layout
 * page. Undefined when the deck says nothing of that layout.
 */
export function masterGraphicsFor(
  doc: ArtboardDocument,
  layout: string,
): CanvasElement[] | undefined {
  const copies = (els: CanvasElement[]) =>
    els.map((el): CanvasElement => ({ ...cloneElement(el), locked: true, master: true }))
  // a slide that hides them (or hid them, saved: showMasterSp="0") shows nothing to copy
  const shown = doc.pages.find(
    (p) =>
      p.layout === layout &&
      p.elements.some((el) => el.master) &&
      !p.elements.some((el) => el.master && el.hidden),
  )
  if (shown) return copies(shown.elements.filter((el) => el.master))
  const lp = doc.masters?.find((m) => m.kind === 'layout' && m.layout === layout)
  if (!lp) return undefined
  return copies(layoutGraphics(doc.masters!, lp))
}

/**
 * Change Layout and New Slide: the page's placeholders move to the layout's boxes by role
 * (`applyLayout`), a new one takes its layout page box's font, colour and italic, and the
 * layout's background graphics replace the old copies (hidden ones stay hidden).
 */
export function placeOnLayout(doc: ArtboardDocument, page: Page, layout: SlideLayout): void {
  const had = new Set(page.elements)
  const copies = masterGraphicsFor(doc, layout.id)
  applyLayout(page, layout)
  const lp = doc.masters?.find((m) => m.kind === 'layout' && m.layout === layout.id)
  for (const el of page.elements) {
    if (!isPlaceholder(el)) continue
    const box = lp?.page.elements.find(
      (b): b is TextElement => isPlaceholder(b) && b.placeholder === el.placeholder,
    )
    if (box && !box.hidden) inheritLayoutText(el, box, !had.has(el))
    if (box && !had.has(el))
      Object.assign(el, { insets: box.insets, verticalAlign: box.verticalAlign })
    if (had.has(el) || el.paragraphs) continue
    if (box) Object.assign(el, { fontFamily: box.fontFamily, color: box.color, italic: box.italic })
    else if (contrastRatio(el.color, firstColour(page.background)) < 3) el.color = '#ffffff'
  }
  if (!copies) return
  const hidden = page.elements.some((el) => el.master && el.hidden)
  page.elements = [
    ...copies.map((el) => (hidden ? { ...el, hidden: true } : el)),
    ...page.elements.filter((el) => !el.master),
  ]
}

/**
 * Closing Slide Master view: every slide gets the current shapes of the master and of its
 * layout as its `master` copies (hidden ones stay hidden), its placeholders move to its
 * layout's, and a slide still on the old inherited background takes the new one.
 * `before` is the master pages as they were when the view opened.
 */
export function propagateMasters(doc: ArtboardDocument, before: MasterPage[]): void {
  const masters = doc.masters ?? []
  const master = masters.find((m) => m.kind === 'master')
  const layoutPage = (id: string | undefined) =>
    masters.find((m) => m.kind === 'layout' && m.layout === id)
  // the master's placeholders pass their text style to the layouts' of the same role
  const oldMaster = before.find((m) => m.kind === 'master')
  const role = (mp: MasterPage | undefined, r: TextElement['placeholder']) =>
    mp?.page.elements.find((el): el is TextElement => isPlaceholder(el) && el.placeholder === r)
  for (const lp of masters)
    if (lp.kind === 'layout')
      for (const el of lp.page.elements)
        if (isPlaceholder(el))
          inherit(el, role(oldMaster, el.placeholder), role(master, el.placeholder), [
            'fontFamily',
            'color',
            'italic',
            'fontSize',
            'fontWeight',
          ])
  // the layouts of these masters are rebuilt; another master's (an imported deck's) stay
  const own = new Set([...before, ...masters].map((m) => m.layout))
  doc.layouts = [
    ...masters.filter((m) => m.kind === 'layout').map(layoutOfPage),
    ...(doc.layouts ?? []).filter((l) => !own.has(l.id)),
  ]
  // a layout whose background was changed in the view has its own; the others show the
  // master's
  for (const lp of masters) {
    if (lp.kind !== 'layout') continue
    const was = before.find((m) => m.id === lp.id)
    if (was && !same(backdrop(was.page), backdrop(lp.page))) lp.ownBackground = true
    if (!lp.ownBackground && master && !same(backdrop(lp.page), backdrop(master.page)))
      setBackdrop(lp.page, backdrop(master.page))
  }

  for (const page of doc.pages) {
    const lp = layoutPage(page.layout)
    // a slide on a layout of another master (an imported deck's) is not these masters'; a
    // slide on no layout shows the master's
    if (page.layout && !lp) continue
    // a slide still on the background it inherited takes the new inherited one
    const was = inheritedBackground(before, page.layout)
    const now = inheritedBackground(masters, page.layout)
    if (was && now && !same(was, now) && same(backdrop(page), was)) setBackdrop(page, now)

    // background graphics: replaced when the master's or the layout's changed, or the
    // layout now shows or hides the master's (hidden ones stay hidden); untouched slides
    // keep their copies as they are
    const oldLayout = before.find((m) => m.kind === 'layout' && m.layout === page.layout)
    const graphicsChanged =
      !same(graphics(oldMaster), graphics(master)) ||
      !same(graphics(oldLayout), graphics(lp)) ||
      !!oldLayout?.hidesMaster !== !!lp?.hidesMaster
    if (graphicsChanged) {
      const hidden = page.elements.some((el) => el.master && el.hidden)
      const copies = layoutGraphics(masters, lp).map((el): CanvasElement => ({
        ...cloneElement(el),
        locked: true,
        master: true,
        ...(hidden ? { hidden: true } : {}),
      }))
      page.elements = [...copies, ...page.elements.filter((el) => !el.master)]
    }

    // placeholders follow the layout's box, text size and alignment when those changed
    if (!lp) continue
    const boxes = lp.page.elements.filter(isPlaceholder)
    const oldBoxes = new Map(
      (oldLayout?.page.elements.filter(isPlaceholder) ?? []).map((b) => [b.placeholder, b]),
    )
    for (const el of page.elements) {
      if (!isPlaceholder(el)) continue
      const box = boxes.find((b) => b.placeholder === el.placeholder)
      if (box) inherit(el, oldBoxes.get(box.placeholder), box, ['fontFamily', 'color', 'italic'])
      if (!box || same(placement(box), placement(oldBoxes.get(box.placeholder)))) continue
      Object.assign(el, {
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
        fontSize: box.fontSize,
        fontWeight: box.fontWeight,
        align: box.align,
      })
      if (box.verticalAlign) el.verticalAlign = box.verticalAlign
      else delete el.verticalAlign
    }
  }
}
