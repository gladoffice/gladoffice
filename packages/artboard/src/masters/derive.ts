// SPDX-License-Identifier: Apache-2.0
// Masters derived from the deck's design (docs/spec/editors.md, Masters derived from the
// deck's design): a template deck's master and layouts, taken from its own slides.
import { depthOf } from '../animation/depth'
import { effectsOf } from '../animation/effects'
import { resolveKind } from '../export/html/kind'
import { builtinLayouts, layoutsOf, placeholderBox, promptOf } from '../layouts/layouts'
import type {
  ArtboardDocument,
  CanvasElement,
  DocTheme,
  MasterPage,
  Page,
  PlaceholderRole,
  SchemeSet,
  TextElement,
} from '../types'
import { OFFICE_THEME } from '../utils/theme'
import { layoutOfPage, mastersOf } from './masters'

/** PowerPoint's name for the layout of each page role (template-semantics.md, Roles) */
const LAYOUT_NAMES: Record<string, string> = {
  title: 'Title Slide',
  section: 'Section Header',
  content: 'Title and Content',
  'two-content': 'Two Content',
  comparison: 'Comparison',
  picture: 'Picture with Caption',
  quote: 'Quote',
  stats: 'Stats',
  agenda: 'Agenda',
  team: 'Team',
  timeline: 'Timeline',
  closing: 'Closing',
}

/** the roles a shared shape may have: decoration and page furniture */
const SHARED_ROLES = new Set([undefined, 'brand', 'logo', 'footer', 'page-number'])
const SHARED_TYPES = new Set(['text', 'image', 'shape', 'line', 'group'])
/** px around a shared shape that nothing below it may reach */
const MARGIN = 24
/** the share of the derived slides a master shape stands on */
const ALMOST = 0.8

/** what a placeholder box takes from the slides' boxes */
const BOX_KEYS = [
  'x',
  'y',
  'width',
  'height',
  'rotation',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'italic',
  'color',
  'align',
  'verticalAlign',
  'insets',
  'lineHeight',
  'letterSpacing',
  'textTransform',
] as const

const key = (v: unknown) => JSON.stringify(v ?? null)

/** the most common item by `by` (on a tie the first) */
function mode<T>(items: T[], by: (t: T) => string): T | undefined {
  const count = new Map<string, { n: number; item: T }>()
  for (const item of items) {
    const k = by(item)
    const c = count.get(k)
    if (c) c.n++
    else count.set(k, { n: 1, item })
  }
  let best: { n: number; item: T } | undefined
  for (const c of count.values()) if (!best || c.n > best.n) best = c
  return best?.item
}

/** an element as compared across slides: everything but ids, names and locks */
function signature(el: CanvasElement): string {
  return JSON.stringify(el, (k, v: unknown) =>
    k === 'id' || k === 'name' || k === 'locked' ? undefined : v,
  )
}

/** a copy with ids `${prefix}-n`, children included (the same deck, the same ids) */
function copyWithIds(el: CanvasElement, prefix: string): CanvasElement {
  const copy = structuredClone(el)
  let n = 0
  const reId = (e: CanvasElement) => {
    e.id = `${prefix}-${n++}`
    delete e.locked
    delete e.master
    if (e.type === 'group') e.children.forEach(reId)
  }
  reId(copy)
  return copy
}

/** the role of the slide's text a layout's placeholder of that role stands for */
function placeholderRole(el: CanvasElement): PlaceholderRole | undefined {
  if (el.type !== 'text') return undefined
  if (el.placeholder) return el.placeholder
  if (el.role === 'title' || el.role === 'subtitle') return el.role
  if (el.role === 'body' || el.role === 'list') return 'body'
  return undefined
}

/** each placeholder role's text box on the slide: the first top-level one */
function boxesOf(page: Page): Partial<Record<PlaceholderRole, TextElement>> {
  const out: Partial<Record<PlaceholderRole, TextElement>> = {}
  for (const el of page.elements) {
    const role = placeholderRole(el)
    if (role && !out[role]) out[role] = el as TextElement
  }
  return out
}

const styleKey = (el: TextElement) => key(BOX_KEYS.map((k) => el[k]))

/** a master's or layout's placeholder made from a slide's box: its place and style, the prompt */
function promptBox(el: TextElement, role: PlaceholderRole, id: string): TextElement {
  const box = placeholderBox({
    role,
    x: el.x,
    y: el.y,
    width: el.width,
    height: el.height,
    fontSize: el.fontSize,
  })
  for (const k of BOX_KEYS) if (el[k] !== undefined) Object.assign(box, { [k]: el[k] })
  box.id = id
  box.text = promptOf(role)
  return box
}

/** the box a page draws on, rotated, `MARGIN` wider each way */
function bounds(el: CanvasElement): [number, number, number, number] {
  const r = ((el.rotation || 0) * Math.PI) / 180
  const c = Math.abs(Math.cos(r))
  const s = Math.abs(Math.sin(r))
  const w = el.width * c + el.height * s
  const h = el.width * s + el.height * c
  const cx = el.x + el.width / 2
  const cy = el.y + el.height / 2
  return [cx - w / 2 - MARGIN, cy - h / 2 - MARGIN, cx + w / 2 + MARGIN, cy + h / 2 + MARGIN]
}

const overlaps = (a: CanvasElement, b: CanvasElement) => {
  const [ax, ay, ax2, ay2] = bounds(a)
  const [bx, by, bx2, by2] = bounds(b)
  return ax < bx2 && bx < ax2 && ay < by2 && by < ay2
}

const withChildren = (el: CanvasElement): CanvasElement[] =>
  el.type === 'group' ? [el, ...el.children.flatMap(withChildren)] : [el]

/** the elements whose click starts an effect: in PowerPoint only a slide's own shape can */
const clickedOn = (page: Page) =>
  new Set(page.elements.flatMap(withChildren).flatMap((el) => effectsOf(el).map((a) => a.clickOn)))

type Size = { width: number; height: number }

/** the elements of `page` a master or layout may draw instead of it */
function shareable(page: Page, size: Size): CanvasElement[] {
  const clicked = clickedOn(page)
  return page.elements.filter(
    (el) => mayShare(el, page, size) && !withChildren(el).some((e) => clicked.has(e.id)),
  )
}

function mayShare(el: CanvasElement, page: Page, size: Size) {
  if (!SHARED_TYPES.has(el.type) || !SHARED_ROLES.has(el.role)) return false
  if (el.hidden || el.master || el.animation || el.animations?.length || el.link) return false
  if (el.chrome) return false
  // the dialog changes a Header and Footer box on its slide
  if (el.type === 'text' && (el.placeholder || el.field || el.footer)) return false
  // a camera move leaves fixed and page-plane elements where they are, and only those
  if (page.camera) {
    const depth = depthOf(el, size)
    if (depth !== null && depth !== 0) return false
  }
  return true
}

/**
 * The shapes `pages` share, as signatures in z-order: each stands once on at least `min`
 * of them, and drawing them behind everything else changes nothing (nothing below one that
 * is not shared, nor `fixed` above it, overlaps it). `fixed`: what each page already gives
 * to a master below.
 */
function sharedShapes(
  pages: Page[],
  min: number,
  size: Size,
  fixed: (page: Page) => Set<CanvasElement> = () => new Set(),
): string[] {
  // each page's shareable elements by signature (a signature twice on a page is not shared)
  const index = pages.map((page) => {
    const at = new Map<string, number>()
    const twice = new Set<string>()
    const free = new Set(shareable(page, size))
    page.elements.forEach((el, i) => {
      if (fixed(page).has(el) || !free.has(el)) return
      const sig = signature(el)
      if (at.has(sig)) twice.add(sig)
      else at.set(sig, i)
    })
    for (const sig of twice) at.delete(sig)
    return at
  })
  const count = new Map<string, number>()
  for (const at of index) for (const sig of at.keys()) count.set(sig, (count.get(sig) ?? 0) + 1)
  let cands = [...count].filter(([, n]) => n >= min).map(([sig]) => sig)
  if (!cands.length) return []
  // in the z-order of the page that has most of them
  const ref = index.reduce((a, b) =>
    cands.filter((s) => b.has(s)).length > cands.filter((s) => a.has(s)).length ? b : a,
  )
  cands.sort((a, b) => (ref.get(a) ?? Infinity) - (ref.get(b) ?? Infinity))

  for (let changed = true; changed && cands.length;) {
    changed = false
    // the shared ones keep their order on every page
    const kept: string[] = []
    for (const c of cands)
      if (
        index.every((at) => !at.has(c) || kept.every((k) => !at.has(k) || at.get(k)! < at.get(c)!))
      )
        kept.push(c)
    if (kept.length < cands.length) changed = true
    cands = kept
    // nothing that stays on the slide is below a shared one and overlaps it
    const set = new Set(cands)
    const bad = cands.find((c) =>
      pages.some((page, p) => {
        const i = index[p]!.get(c)
        if (i === undefined) return false
        const el = page.elements[i]!
        const below = fixed(page)
        return page.elements.some((other, j) => {
          if (j === i) return false
          if (below.has(other)) return j > i && overlaps(el, other)
          const sharedHere = index[p]!.get(signature(other)) === j && set.has(signature(other))
          return j < i && !sharedHere && overlaps(el, other)
        })
      }),
    )
    if (bad) {
      cands = cands.filter((c) => c !== bad)
      changed = true
      continue
    }
    // enough pages have every one of them, else the least common goes
    const showing = index.filter((at) => cands.every((c) => at.has(c))).length
    if (showing < min) {
      const least = cands.reduce((a, b) => (count.get(b)! <= count.get(a)! ? b : a))
      cands = cands.filter((c) => c !== least)
      changed = true
    }
  }
  return cands
}

/** the elements of `page` with these signatures (the shared ones it has) */
const withSignatures = (page: Page, sigs: string[], size: Size) => {
  const want = new Set(sigs)
  return shareable(page, size).filter((el) => want.has(signature(el)))
}

const pageOf = (background: Page['background'], id: string, elements: CanvasElement[]): Page => ({
  id,
  background: structuredClone(background),
  elements,
})

/**
 * The deck with masters: its own; else derived from the slides on no layout of the deck
 * (a template's); else a blank master and a page per layout. Slides draw as they did: only
 * `masters`, `layouts`, the slides' `layout` and their `placeholder` and `master` marks
 * are new. Deterministic, and `doc` is not changed.
 */
export function withMasters(doc: ArtboardDocument): ArtboardDocument {
  if (doc.masters?.length) return doc
  const known = layoutsOf(doc)
  const isKnown = (id: string | undefined) => !!id && known.some((l) => l.id === id)
  if (doc.pages.every((p) => isKnown(p.layout))) return { ...doc, masters: mastersOf(doc) }

  const pages = structuredClone(doc.pages)
  const free = pages.filter((p) => !isKnown(p.layout))
  const size = { width: doc.width, height: doc.height }
  const boxes = new Map(free.map((p) => [p, boxesOf(p)]))

  // the layouts: one per page role, else per placeholder roles and picture
  const groups = new Map<string, Page[]>()
  const clusters: string[] = []
  for (const page of free) {
    let id: string | undefined = page.role
    if (!id) {
      const shape =
        Object.keys(boxes.get(page)!).sort().join('+') +
        (page.elements.some((el) => el.type === 'image' && el.role === 'picture') ? '+picture' : '')
      if (!clusters.includes(shape)) clusters.push(shape)
      id = String(clusters.indexOf(shape) + 1)
    }
    const group = groups.get(id)
    if (group) group.push(page)
    else groups.set(id, [page])
  }

  // the master: the most common background, title and body; the shapes almost all share
  const allBoxes = (role: PlaceholderRole, of: Page[]) =>
    of.flatMap((p) => (boxes.get(p)![role] ? [boxes.get(p)![role]!] : []))
  const background = mode(free, (p) => key(p.background))!.background
  const masterSigs =
    free.length >= 3 ? sharedShapes(free, Math.max(2, Math.ceil(ALMOST * free.length)), size) : []
  const showing = new Set(
    free.filter((p) => withSignatures(p, masterSigs, size).length === masterSigs.length),
  )
  const masterId = 'glad-master'
  const title = mode(allBoxes('title', free), styleKey)
  const body = mode(allBoxes('body', free), styleKey)
  const fallback = builtinLayouts(doc.width, doc.height).find((l) => l.id === 'title-content')!
  const masterBox = (role: 'title' | 'body', own: TextElement | undefined, other?: TextElement) => {
    if (own) return promptBox(own, role, `${masterId}-${role}`)
    const box = placeholderBox(fallback.placeholders.find((p) => p.role === role)!)
    box.id = `${masterId}-${role}`
    box.text = promptOf(role)
    if (other) Object.assign(box, { fontFamily: other.fontFamily, color: other.color })
    return box
  }
  const firstShowing = free.find((p) => showing.has(p))
  const master: MasterPage = {
    id: masterId,
    name: 'Slide Master',
    kind: 'master',
    page: pageOf(background, `${masterId}-page`, [
      ...(firstShowing
        ? withSignatures(firstShowing, masterSigs, size).map((el, i) =>
            copyWithIds(el, `${masterId}-s${i}`),
          )
        : []),
      masterBox('title', title, body),
      masterBox('body', body, title),
    ]),
  }

  const layoutPages: MasterPage[] = []
  for (const [groupId, group] of groups) {
    const layout = `template-${groupId}`
    const id = `glad-layout-${layout}`
    const showsMaster = group.every((p) => showing.has(p))
    const fixed = (p: Page) => new Set(showsMaster ? withSignatures(p, masterSigs, size) : [])
    const sigs = group.length >= 2 ? sharedShapes(group, group.length, size, fixed) : []
    const bg = mode(group, (p) => key(p.background))!.background
    const placeholders = (['title', 'subtitle', 'body'] as const).flatMap((role) => {
      const box = mode(allBoxes(role, group), styleKey)
      return box ? [promptBox(box, role, `${id}-${role}`)] : []
    })
    layoutPages.push({
      id,
      name: LAYOUT_NAMES[groupId] ?? `Layout ${groupId}`,
      kind: 'layout',
      layout,
      ...(key(bg) !== key(background) ? { ownBackground: true } : {}),
      ...(!showsMaster && masterSigs.length ? { hidesMaster: true } : {}),
      page: pageOf(bg, `${id}-page`, [
        ...withSignatures(group[0]!, sigs, size).map((el, i) => copyWithIds(el, `${id}-s${i}`)),
        ...placeholders,
      ]),
    })
    // the slides: on the layout, their boxes its placeholders, the shared shapes marked
    for (const page of group) {
      page.layout = layout
      for (const [role, el] of Object.entries(boxes.get(page)!))
        el.placeholder = role as PlaceholderRole
      for (const el of [...fixed(page), ...withSignatures(page, sigs, size)]) {
        el.master = true
        el.locked = true
      }
    }
  }

  // the layouts the other slides are on keep their pages, as a blank master gives them
  const used = known.filter((l) => pages.some((p) => p.layout === l.id && !free.includes(p)))
  const builtins = used.length
    ? mastersOf({ ...doc, layouts: used }).filter((m) => m.kind === 'layout')
    : []
  for (const [i, m] of builtins.entries()) {
    m.id = `glad-layout-${i}-${m.layout}`
    m.page.id = `${m.id}-page`
    m.page.background = structuredClone(background)
    m.page.elements.forEach((el, k) => (el.id = `${m.id}-${k}`))
  }

  const masters = [master, ...layoutPages, ...builtins]
  return {
    ...doc,
    pages,
    masters,
    layouts: masters.filter((m) => m.kind === 'layout').map(layoutOfPage),
  }
}

/**
 * The deck as PowerPoint export writes its master and layouts: with its own masters, or
 * derived ones; undefined for a design, or a deck on built-in layouts only that never had
 * masters (it keeps the blank master part).
 */
export function mastersForExport(doc: ArtboardDocument): ArtboardDocument | undefined {
  if (resolveKind(doc) !== 'deck') return undefined
  const d = withMasters(doc)
  return doc.masters?.length || d.pages !== doc.pages ? d : undefined
}

// ───────────────────────── the theme

const rgb = (css: string): [number, number, number] | undefined => {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(css.trim())
  if (!m) return undefined
  const h = m[1]!.length === 3 ? [...m[1]!].map((c) => c + c).join('') : m[1]!.slice(0, 6)
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number]
}
const hex = (css: string) => {
  const c = rgb(css)
  return c ? `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}` : undefined
}
const luminance = ([r, g, b]: [number, number, number]) => (0.299 * r + 0.587 * g + 0.114 * b) / 255
const chroma = ([r, g, b]: [number, number, number]) =>
  (Math.max(r, g, b) - Math.min(r, g, b)) / 255

/** colours by how much the slides use them, most used first */
function ranked(entries: Array<[string | undefined, number]>): string[] {
  const n = new Map<string, number>()
  for (const [css, weight] of entries) {
    const h = css && hex(css)
    if (h) n.set(h, (n.get(h) ?? 0) + weight)
  }
  return [...n].sort((a, b) => b[1] - a[1]).map(([h]) => h)
}

/** the colours the slides use: text by its length, fills and backgrounds by count */
function slideColors(doc: ArtboardDocument) {
  const text: Array<[string | undefined, number]> = []
  const fill: Array<[string | undefined, number]> = []
  const walk = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.hidden) continue
      if (el.type === 'text') text.push([el.color, Math.max(1, el.text.length)])
      if (el.type === 'shape' && typeof el.fill === 'string') fill.push([el.fill, 1])
      if (el.type === 'group') walk(el.children)
    }
  }
  for (const page of doc.pages) {
    if (typeof page.background === 'string') fill.push([page.background, 3])
    walk(page.elements)
  }
  return { text: ranked(text), all: ranked([...text, ...fill]), fill: ranked(fill) }
}

/** the theme colours from the shown colour scheme */
function schemeTheme(set: SchemeSet): DocTheme['colors'] {
  const o = OFFICE_THEME.colors
  const h = (css: string, or: string) => hex(css) ?? or
  return {
    ...o,
    dk1: h(set.text, o.dk1),
    lt1: h(set.ground, o.lt1),
    dk2: h(set.muted, o.dk2),
    lt2: h(set.surface, o.lt2),
    accent1: h(set.primary, o.accent1),
    accent2: h(set.accent, o.accent2),
    accent3: h(set.accent2, o.accent3),
    accent4: h(set.line, o.accent4),
  }
}

/**
 * The deck's theme for PowerPoint: its own; else its colour scheme's colours, else the
 * colours its slides use; the heading and body fonts of its master.
 */
export function deriveTheme(doc: ArtboardDocument): DocTheme {
  if (doc.theme) return doc.theme
  const master = withMasters(doc).masters!.find((m) => m.kind === 'master')
  const font = (role: PlaceholderRole) =>
    master?.page.elements.find(
      (el): el is TextElement => el.type === 'text' && el.placeholder === role,
    )?.fontFamily
  const fonts = {
    major: font('title') ?? OFFICE_THEME.fonts.major,
    minor: font('body') ?? font('title') ?? OFFICE_THEME.fonts.minor,
  }
  const scheme = doc.colorScheme
  if (scheme) return { name: 'Custom', colors: schemeTheme(scheme[scheme.shown ?? 'light']), fonts }

  const o = OFFICE_THEME.colors
  const { text, all, fill } = slideColors(doc)
  const dark = all.filter((h) => luminance(rgb(h)!) < 0.35)
  const light = all.filter((h) => luminance(rgb(h)!) > 0.75)
  const dk1 = text.find((h) => luminance(rgb(h)!) < 0.35) ?? dark[0] ?? o.dk1
  const lt1 = fill.find((h) => luminance(rgb(h)!) > 0.75) ?? light[0] ?? o.lt1
  const dk2 = dark.find((h) => h !== dk1) ?? o.dk2
  const lt2 = light.find((h) => h !== lt1) ?? o.lt2
  const taken = new Set([dk1, lt1, dk2, lt2])
  const accents = all.filter((h) => !taken.has(h) && chroma(rgb(h)!) >= 0.25).slice(0, 6)
  const slots = ['accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'] as const
  const colors = { ...o, dk1, lt1, dk2, lt2 }
  slots.forEach((slot, i) => {
    if (accents[i]) colors[slot] = accents[i]!
  })
  return { name: 'Custom', colors, fonts }
}
