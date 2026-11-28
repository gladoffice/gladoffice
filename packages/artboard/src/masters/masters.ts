// SPDX-License-Identifier: Apache-2.0
// Slide Master view (docs/spec/editors.md, Slide Master view): the master and its layouts
// as pages, and what closing the view does to the slides.
import { asPlaceholder, layoutsOf, placeholderBox, promptOf } from '../layouts/layouts'
import type {
  ArtboardDocument,
  CanvasElement,
  MasterPage,
  Page,
  SlideLayout,
  TextElement,
} from '../types'
import { cloneElement } from '../utils/factory'
import { uid } from '../utils/id'

const isPlaceholder = (el: CanvasElement): el is TextElement =>
  el.type === 'text' && !!el.placeholder

/** the master and a page per layout, made from `layouts` for a deck that has none */
export function mastersOf(doc: ArtboardDocument): MasterPage[] {
  if (doc.masters?.length) return doc.masters
  const layouts = layoutsOf(doc)
  const prompt = (ph: SlideLayout['placeholders'][number]) => {
    const el = placeholderBox(ph)
    el.text = promptOf(ph.role)
    return el
  }
  const titleContent =
    layouts.find((l) => l.id === 'title-content' || /title and content/i.test(l.name)) ?? layouts[0]
  const page = (elements: CanvasElement[]): Page => ({
    id: uid(),
    background: '#ffffff',
    elements,
  })
  return [
    {
      id: uid(),
      name: 'Slide Master',
      kind: 'master',
      page: page(titleContent ? titleContent.placeholders.map(prompt) : []),
    },
    ...layouts.map((l): MasterPage => ({
      id: uid(),
      name: l.name,
      kind: 'layout',
      layout: l.id,
      page: page(l.placeholders.map(prompt)),
    })),
  ]
}

/** a layout page's placeholders as the `SlideLayout` new slides and Change Layout use */
export function layoutOfPage(mp: MasterPage): SlideLayout {
  return {
    id: mp.layout ?? mp.id,
    name: mp.name,
    placeholders: mp.page.elements.filter(isPlaceholder).map((el) =>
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

/** the background a slide of a layout inherits: the layout's own, else the master's */
function inheritedBackground(masters: MasterPage[], layout: string | undefined) {
  const lp = masters.find((m) => m.kind === 'layout' && m.layout === layout)
  return lp?.ownBackground
    ? lp.page.background
    : masters.find((m) => m.kind === 'master')?.page.background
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
  doc.layouts = masters.filter((m) => m.kind === 'layout').map(layoutOfPage)
  // a layout whose background was changed in the view has its own; the others show the
  // master's
  for (const lp of masters) {
    if (lp.kind !== 'layout') continue
    const was = before.find((m) => m.id === lp.id)
    if (was && !same(was.page.background, lp.page.background)) lp.ownBackground = true
    if (!lp.ownBackground && master)
      lp.page.background = JSON.parse(JSON.stringify(master.page.background)) as Page['background']
  }

  for (const page of doc.pages) {
    const lp = layoutPage(page.layout)
    // a slide still on the background it inherited takes the new inherited one
    const was = inheritedBackground(before, page.layout)
    const now = inheritedBackground(masters, page.layout)
    if (was !== undefined && now !== undefined && same(page.background, was))
      page.background = JSON.parse(JSON.stringify(now)) as Page['background']

    // background graphics: replaced when the master's or the layout's changed (hidden
    // ones stay hidden); untouched slides keep their copies as they are
    const oldLayout = before.find((m) => m.kind === 'layout' && m.layout === page.layout)
    const graphicsChanged =
      !same(graphics(oldMaster), graphics(master)) || !same(graphics(oldLayout), graphics(lp))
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
