// SPDX-License-Identifier: Apache-2.0
// Slide layouts and placeholders (docs/spec/editors.md, Layouts and placeholders).
import type { ArtboardDocument, Page, PlaceholderRole, SlideLayout, TextElement } from '../types'
import { normalizeText, resolveStyle, textParagraphs } from '../text/runs'
import { createText } from '../utils/factory'
import { slideScale } from '../utils/pages'

/** PowerPoint's built-in layouts on its 16:9 slide (EMU), scaled to the page */
const BASE = { w: 12192000, h: 6858000 }
type Box = [number, number, number, number]
const TITLE: Box = [838200, 365125, 10515600, 1325563]
const BODY: Box = [838200, 1825625, 10515600, 4351338]
const contentPlaceholder = Symbol('built-in content placeholder')
type Placeholder = SlideLayout['placeholders'][number] & { [contentPlaceholder]?: true }
const CONTENT = { [contentPlaceholder]: true } as const
/** px on a 1920-wide slide (1 pt = 2 px) */
const BUILTIN: {
  id: string
  name: string
  boxes: [PlaceholderRole, Box, number, Partial<Placeholder>?][]
}[] = [
  {
    id: 'title-slide',
    name: 'Title Slide',
    boxes: [
      [
        'title',
        [1524000, 1122363, 9144000, 2387600],
        120,
        { align: 'center', verticalAlign: 'bottom' },
      ],
      ['subtitle', [1524000, 3602038, 9144000, 1655762], 48, { align: 'center' }],
    ],
  },
  {
    id: 'title-content',
    name: 'Title and Content',
    boxes: [
      ['title', TITLE, 88],
      ['body', BODY, 56, CONTENT],
    ],
  },
  {
    id: 'section-header',
    name: 'Section Header',
    boxes: [
      ['title', [831850, 1709738, 10515600, 2852737], 120, { verticalAlign: 'bottom' }],
      ['body', [831850, 4589463, 10515600, 1500187], 48],
    ],
  },
  {
    id: 'two-content',
    name: 'Two Content',
    boxes: [
      ['title', TITLE, 88],
      ['body', [838200, 1825625, 5181600, 4351338], 56, CONTENT],
      ['body2', [6172200, 1825625, 5181600, 4351338], 56, CONTENT],
    ],
  },
  {
    id: 'comparison',
    name: 'Comparison',
    boxes: [
      ['title', [839788, 365125, 10515600, 1325563], 88],
      [
        'heading',
        [839788, 1681163, 5157787, 823912],
        48,
        { fontWeight: 700, verticalAlign: 'bottom' },
      ],
      ['body', [839788, 2505075, 5157787, 3684588], 48, CONTENT],
      [
        'heading2',
        [6172200, 1681163, 5183188, 823912],
        48,
        { fontWeight: 700, verticalAlign: 'bottom' },
      ],
      ['body2', [6172200, 2505075, 5183188, 3684588], 48, CONTENT],
    ],
  },
  { id: 'title-only', name: 'Title Only', boxes: [['title', TITLE, 88]] },
  { id: 'blank', name: 'Blank', boxes: [] },
]

/** the built-in layouts for a page of this size */
export function builtinLayouts(width: number, height: number): SlideLayout[] {
  const k = slideScale({ width, height })
  return BUILTIN.map(({ id, name, boxes }) => ({
    id,
    name,
    placeholders: boxes.map(([role, [x, y, w, h], size, extra]) => ({
      role,
      x: Math.round((x / BASE.w) * width),
      y: Math.round((y / BASE.h) * height),
      width: Math.round((w / BASE.w) * width),
      height: Math.round((h / BASE.h) * height),
      fontSize: Math.round(size * k),
      ...extra,
    })),
  }))
}

export const layoutsOf = (doc: Pick<ArtboardDocument, 'layouts' | 'width' | 'height'>) =>
  doc.layouts?.length ? doc.layouts : builtinLayouts(doc.width, doc.height)

/** the prompt an empty placeholder shows (an English key, translated by the UI) */
const PROMPTS: Record<PlaceholderRole, string> = {
  title: 'Click to add title',
  subtitle: 'Click to add subtitle',
  body: 'Click to add text',
  body2: 'Click to add text',
  heading: 'Click to add text',
  heading2: 'Click to add text',
}

/**
 * A layout's placeholder read back from its box (a master's layout page): a bulleted body that
 * shrinks on overflow is a content placeholder again, so slides made from it keep their list.
 */
export const asPlaceholder = (
  ph: SlideLayout['placeholders'][number],
  el: TextElement,
): SlideLayout['placeholders'][number] =>
  el.listStyle === 'bullet' && el.autofit === 'shrink' ? { ...ph, ...CONTENT } : ph

/** a placeholder's prompt; a role this version does not know (kept from a newer file) prompts as body text */
export const promptOf = (role: string): string => PROMPTS[role as PlaceholderRole] ?? PROMPTS.body

/** an empty placeholder box for a layout's placeholder */
export function placeholderBox(ph: Placeholder): TextElement {
  const el = createText({
    text: '',
    x: ph.x,
    y: ph.y,
    width: ph.width,
    height: ph.height,
    fontSize: ph.fontSize,
    ...(ph.fontWeight ? { fontWeight: ph.fontWeight } : {}),
    ...(ph.align ? { align: ph.align } : {}),
  })
  el.autoHeight = false
  el.placeholder = ph.role
  if (ph[contentPlaceholder]) {
    el.listStyle = 'bullet'
    el.autofit = 'shrink'
  }
  if (ph.verticalAlign && ph.verticalAlign !== 'top') el.verticalAlign = ph.verticalAlign
  return el
}

/** the elements of a new page made from a layout */
export const layoutElements = (layout: SlideLayout) => layout.placeholders.map(placeholderBox)

/**
 * Change a page's layout: each placeholder of a role moves to the new layout's box for that
 * role, the roles it lacks are added empty, and every other element stays where it is.
 */
export function applyLayout(page: Page, layout: SlideLayout): void {
  const used = new Set<TextElement>()
  for (const ph of layout.placeholders) {
    const el = page.elements.find(
      (e): e is TextElement => e.type === 'text' && e.placeholder === ph.role && !used.has(e),
    )
    if (el) {
      used.add(el)
      Object.assign(el, { x: ph.x, y: ph.y, width: ph.width, height: ph.height })
    } else page.elements.push(placeholderBox(ph))
  }
  page.layout = layout.id
}

const fonts = ['fontSize', 'fontFamily', 'fontWeight', 'italic', 'color', 'letterSpacing'] as const
const list = [
  'listStyle',
  'bulletChar',
  'numberStyle',
  'bulletColor',
  'bulletSize',
  'numberStart',
] as const
// A .glad save sorts object keys.
const markerKey = (m: unknown) => JSON.stringify(m, Object.keys(m ?? {}).sort())

export function inheritLayoutText(
  el: TextElement,
  box: TextElement,
  fresh: boolean,
  reset = fresh,
) {
  if (fresh && box.paragraphs?.[0]?.inherited)
    el.paragraphs = [{ inherited: {}, runs: [{ text: '' }] }]
  const paragraphs = el.paragraphs
  if (!paragraphs?.some((p) => p.inherited)) return
  const levels = textParagraphs(box)
  const base: Partial<TextElement> = {}
  // Resolve every run against the old base before folding shared values back into it.
  for (const p of paragraphs) {
    const from = levels.find((q) => (q.level ?? 0) === (p.level ?? 0)) ?? levels[0]!
    const style = resolveStyle(box, from.runs[0]!)
    const old = p.inherited
    const next = { ...old }
    for (const key of fonts) {
      for (const run of p.runs) {
        const value = run[key] ?? el[key]
        const take = reset || value === old?.[key]
        if (take && value === el[key] && !(key in base)) Object.assign(base, { [key]: style[key] })
        Object.assign(run, { [key]: take ? style[key] : value })
      }
      if (reset || old?.[key] !== undefined) Object.assign(next, { [key]: style[key] })
    }
    const align = p.align ?? el.align
    p.align = align
    if (reset || old?.align === align) {
      next.align = p.align = from.align ?? box.align
      if (align === el.align) base.align ??= p.align
    }
    for (const key of ['spaceBefore', 'spaceAfter'] as const)
      if (reset || old?.[key] === (p[key] ?? 0)) {
        p[key] = from[key]
        next[key] = from[key] ?? 0
      }
    if (reset || markerKey(old?.marker) === markerKey(p.marker ?? null)) {
      p.marker = from.marker
        ? { ...from.marker, ...(p.marker?.soft ? { soft: true, text: '' } : {}) }
        : undefined
      next.marker = p.marker ?? null
      if (p === paragraphs[0]) {
        for (const key of list) Object.assign(el, { [key]: box[key] })
      }
    }
    if (reset || old?.lineHeight === el.lineHeight)
      next.lineHeight = base.lineHeight = box.lineHeight
    if (
      p === paragraphs[0] &&
      (reset || old?.autofit === (el.autoHeight ? 'resize' : (el.autofit ?? 'none')))
    ) {
      el.autoHeight = box.autoHeight
      el.autofit = box.autofit
      next.autofit = box.autoHeight ? 'resize' : (box.autofit ?? 'none')
      delete el.fontScale
      delete el.lnSpcReduction
    }
    if (old || reset) p.inherited = next
  }
  Object.assign(el, base)
  normalizeText(el)
}

/**
 * PowerPoint's Reset Slide: every placeholder back to its layout's box, text size, weight
 * and alignment (the text stays); missing placeholders come back empty.
 */
export function resetPage(
  page: Page,
  layout: SlideLayout,
  masters?: ArtboardDocument['masters'],
): void {
  const had = new Set(page.elements)
  applyLayout(page, layout)
  for (const ph of layout.placeholders) {
    const el = page.elements.find(
      (e): e is TextElement => e.type === 'text' && e.placeholder === ph.role,
    )
    if (!el) continue
    el.fontSize = ph.fontSize
    el.fontWeight = ph.fontWeight ?? 400
    el.align = ph.align ?? 'left'
    if (ph.verticalAlign && ph.verticalAlign !== 'top') el.verticalAlign = ph.verticalAlign
    else delete el.verticalAlign
    el.rotation = 0
    const box = masters
      ?.find((m) => m.layout === layout.id)
      ?.page.elements.find((e) => e.type === 'text' && e.placeholder === ph.role)
    if (box?.type === 'text') inheritLayoutText(el, box, !had.has(el), true)
  }
}

/**
 * The layout `ref` names: an exact id first, then an id or a name in any case; a name two
 * layouts share is 'ambiguous' (docs/spec/agent-editors.md, Slide masters and layouts).
 */
export function findLayout<T extends { id: string; name: string }>(
  list: readonly T[],
  ref: string,
): T | 'ambiguous' | undefined {
  const want = ref.toLowerCase()
  const byId = list.find((l) => l.id === ref) ?? list.find((l) => l.id.toLowerCase() === want)
  if (byId) return byId
  const named = list.filter((l) => l.name.toLowerCase() === want)
  return named.length > 1 ? 'ambiguous' : named[0]
}

/** the layout a slide added after this one gets: its own, Title and Content after a title */
export function nextLayout(layouts: SlideLayout[], current: string | undefined): SlideLayout {
  const own = layouts.find((l) => l.id === current)
  const titleSlide = own && own.placeholders.some((p) => p.role === 'subtitle')
  return (
    (own && !titleSlide ? own : undefined) ??
    layouts.find((l) => l.id === 'title-content' || /title and content/i.test(l.name)) ??
    layouts[0]!
  )
}
