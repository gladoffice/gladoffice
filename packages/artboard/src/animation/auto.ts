// SPDX-License-Identifier: Apache-2.0
/**
 * Auto-animate (docs/spec/editors.md, Auto-animate): gives a page entrance animations the
 * way a designer would. Large pictures come first, then the page in reading order; a
 * number comes with its label, a card with its contents, a timeline's nodes along its
 * rail; data groups wait for clicks in a presentation; a video page gets its time.
 * Pure: returns a new page and leaves the input as it is.
 */
import type {
  AnimationEffect,
  CanvasElement,
  DocKind,
  ElementAnimation,
  Page,
  TextElement,
} from '../types'
import { countToken } from './countup'
import { effectsOf } from './effects'

/** what the page is animated for */
export type AnimateMode = 'presentation' | 'video' | 'web' | 'app' | 'intro' | 'logo'

/** the editor's mode for a document kind */
export const modeForKind = (kind: DocKind | undefined): AnimateMode =>
  kind === 'deck'
    ? 'presentation'
    : kind === 'site'
      ? 'web'
      : kind === 'app'
        ? 'app'
        : kind === 'video'
          ? 'video'
          : 'intro'

/** the longest automatic sequence a page gets (ms); a website plays each element as it
 * scrolls into view, so its sequence is never squeezed */
const BUDGET: Record<AnimateMode, number> = {
  presentation: 3000,
  video: 3000,
  web: Infinity,
  app: 1200,
  intro: 2500,
  logo: 1500,
}

interface Box {
  x: number
  y: number
  w: number
  h: number
}
/** an element with its box in page px and its place in paint order */
interface Item {
  el: CanvasElement
  box: Box
  z: number
}
/** one step: the effect, and the ms after the previous step's start */
interface Beat {
  el: CanvasElement
  effect: AnimationEffect
  duration: number
  gap: number
  byParagraph?: boolean
  /** a list revealed point by point, on clicks */
  clicks?: boolean
  /** what the element is in its unit (AutoNote) */
  part?: AutoPart
  /** a timeline node's number along its rail */
  node?: number
}
export type BlockKind = 'unit' | 'title' | 'stat' | 'card' | 'item' | 'timeline' | 'picture'
export type AutoPart = 'rail' | 'node' | 'label' | 'card' | 'deco' | 'figure' | 'caption' | 'mark'
/**
 * What auto-animate made of an element it animated, for auto-animate v2
 * (docs/spec/motion.md, 7.10): its unit's kind, its part in that unit, whether the unit is a
 * large picture played first, and the unit's place in the page's sequence.
 */
export interface AutoNote {
  block: BlockKind
  part?: AutoPart
  large?: boolean
  unit: number
  /** a timeline's rail is horizontal (rails and their nodes) */
  flat?: boolean
  /** a timeline node's or label's node number along the rail */
  node?: number
}
interface Block {
  kind: BlockKind
  box: Box
  /** paint order of its first element: of two overlapping blocks the lower comes first */
  z: number
  beats: Beat[]
  /** holds a large picture: plays before the reading order */
  large?: boolean
}

const STILL_ROLES = new Set(['footer', 'page-number'])
const STILL_DECO = new Set([
  'ground',
  'texture',
  'border',
  'ornament',
  'ornament-line',
  'connector',
  'drawing',
])
/** roles a large short number may count up in, besides `stat` ('' for none) */
const FIGURE_ROLES = new Set(['', 'label', 'heading', 'subtitle', 'eyebrow'])
const PICTURE_ROLES = new Set(['picture', 'video', 'logo', 'icon', 'chart', 'table', 'qr'])
/** text that never labels a timeline's node */
const HEADLINE_ROLES = new Set(['title', 'subtitle', 'eyebrow', 'brand', 'nav', 'footer'])
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/g
const LETTERS = /\p{L}/gu

const area = (b: Box) => Math.max(0, b.w) * Math.max(0, b.h)
const cx = (b: Box) => b.x + b.w / 2
const cy = (b: Box) => b.y + b.h / 2
const inside = (b: Box, of: Box) => {
  const x = cx(b)
  const y = cy(b)
  return x >= of.x && x <= of.x + of.w && y >= of.y && y <= of.y + of.h
}
const union = (boxes: Box[]): Box => {
  const x = Math.min(...boxes.map((b) => b.x))
  const y = Math.min(...boxes.map((b) => b.y))
  const r = Math.max(...boxes.map((b) => b.x + b.w))
  const btm = Math.max(...boxes.map((b) => b.y + b.h))
  return { x, y, w: r - x, h: btm - y }
}
const overlap = (a0: number, a1: number, b0: number, b1: number) =>
  Math.max(0, Math.min(a1, b1) - Math.max(a0, b0))

const paragraphs = (el: TextElement) => el.text.split('\n').filter((p) => p.trim())

/** words to read on a page (numbers count; scripts without spaces by their word breaks) */
function wordCount(text: string): number {
  const Seg = (Intl as unknown as { Segmenter?: typeof Intl.Segmenter }).Segmenter
  if (!Seg) return text.split(/\s+/).filter(Boolean).length
  let n = 0
  for (const s of new Seg(undefined, { granularity: 'word' }).segment(text)) if (s.isWordLike) n++
  return n
}

/** every element with its page box, groups read through or kept whole */
function flatten(els: CanvasElement[], dx: number, dy: number, out: Item[], skip: Set<string>) {
  for (const el of els) {
    const box = { x: el.x + dx, y: el.y + dy, w: el.width, h: el.height }
    if (el.hidden || el.master) continue
    if (effectsOf(el).length) {
      skip.add(el.id)
      continue
    }
    // websites' bands, a collection's items and auto layout's wrappers (no role, ids
    // `<page>-al-<n>`) are read through; other groups move as one
    if (
      el.type === 'group' &&
      (el.role === 'section' || el.role === 'collection' || (!el.role && /-al-\d+$/.test(el.id)))
    ) {
      flatten(el.children, box.x, box.y, out, skip)
      continue
    }
    out.push({ el, box, z: out.length })
  }
}

/** what an element shows where: the same on the page before means it stays */
function signature(it: Item): string {
  const el = it.el
  const what = el.type === 'text' ? el.text : el.type === 'image' ? el.src : el.type
  return JSON.stringify([
    el.id,
    Math.round(it.box.x),
    Math.round(it.box.y),
    el.width,
    el.height,
    what,
  ])
}

/**
 * Give a page its entrance animations for `mode`; `size` is the page's size, `index` its
 * place in the document and `previous` the page before it (what both show in the same
 * place, a recurring brand or header, stays as it is).
 */
export function autoAnimate(
  page: Page,
  mode: AnimateMode,
  size: { width: number; height: number },
  index = 0,
  previous?: Page,
  notes?: Map<string, AutoNote>,
): Page {
  const W = size.width
  const H = size.height
  const pageArea = W * H
  const found: Item[] = []
  flatten(page.elements, 0, 0, found, new Set())
  const before: Item[] = []
  if (previous) flatten(previous.elements, 0, 0, before, new Set())
  const kept = new Set(before.map(signature))
  const items = found.filter((it) => !kept.has(signature(it)))

  const texts = items.filter((i) => i.el.type === 'text') as (Item & { el: TextElement })[]
  const allText = texts.map((t) => t.el.text).join(' ')
  const rtlChars = (allText.match(RTL) ?? []).length
  const rtl =
    rtlChars > (allText.match(LETTERS) ?? []).length / 2 ||
    texts.some((t) => t.el.paragraphs?.some((p) => p.rtl))
  const cover = index === 0 || page.role === 'title'
  const lively = mode === 'presentation' || mode === 'video' || mode === 'web'
  const presenting = mode === 'presentation'

  // a page without a title role: its largest text, when it stands out
  const sizes = texts.map((t) => t.el.fontSize).sort((a, b) => a - b)
  const median = sizes[Math.floor(sizes.length / 2)] ?? 0
  const titled = texts.some((t) => t.el.role === 'title')
  const largest = texts.reduce<(typeof texts)[number] | null>(
    (best, t) => (!best || t.el.fontSize > best.el.fontSize ? t : best),
    null,
  )
  const titleLike = (it: Item) =>
    it.el.role === 'title' ||
    (!titled &&
      !it.el.role &&
      it === largest &&
      it.el.type === 'text' &&
      it.el.fontSize >= median * 1.6)

  const edges = (b: Box) =>
    (b.x <= 2 ? 1 : 0) +
    (b.y <= 2 ? 1 : 0) +
    (b.x + b.w >= W - 2 ? 1 : 0) +
    (b.y + b.h >= H - 2 ? 1 : 0)
  const isPicture = (it: Item) =>
    it.el.type !== 'text' &&
    it.el.type !== 'group' &&
    (PICTURE_ROLES.has(it.el.role ?? '') ||
      (!it.el.role && !it.el.deco && ['image', 'media', 'chart', 'table'].includes(it.el.type)))
  const horizontal = (it: Item) => {
    const turn = (((it.el.rotation % 180) + 180) % 180) / 180
    const upright = turn > 0.25 && turn < 0.75
    return it.el.type === 'line' ? !upright : it.box.w >= it.box.h
  }
  /** a rule: a line, or a shape at most 12 px across and six times longer (24 px at least) */
  const isRule = (it: Item) => {
    if (it.el.role || STILL_DECO.has(it.el.deco ?? '')) return false
    if (it.el.type === 'line') return !it.el.connector && it.box.w >= 24
    if (it.el.type !== 'shape') return false
    const long = Math.max(it.box.w, it.box.h)
    const thin = Math.min(it.box.w, it.box.h)
    return thin <= 12 && long >= thin * 6 && long >= 24
  }
  const ruleLength = (it: Item) => (it.el.type === 'line' ? it.box.w : Math.max(it.box.w, it.box.h))
  const backdrop = (it: Item) => area(it.box) >= pageArea * 0.4 || edges(it.box) >= 2
  const content = (it: Item) =>
    it.el.role
      ? !STILL_ROLES.has(it.el.role)
      : it.el.type === 'text' || it.el.type === 'group' || isPicture(it)
  const stillByKind = (it: Item) =>
    STILL_ROLES.has(it.el.role ?? '') ||
    // an app screen's chrome: its tab bar and its status bar's clock
    (mode === 'app' && (it.el.role === 'nav' || (it.el.role === 'time' && it.box.y < H * 0.06))) ||
    STILL_DECO.has(it.el.deco ?? '') ||
    it.el.opacity < 0.35 ||
    (it.el.type === 'image' && !!it.el.deco)

  // ── the figure a count up rolls: a stat, or a large short text that is mostly its number
  const figure = (it: Item): 'count' | 'fly' | null => {
    if (it.el.type !== 'text') return null
    // a short text only: a longer one that opens with its number is a sentence here
    const found = it.el.text.trim().length <= 24 ? countToken(it.el.text) : null
    // a single digit has nothing to count (a step's number, a rank)
    const token = found && (found.value >= 10 || found.decimals) ? found : null
    if (it.el.role === 'stat') return token ? 'count' : 'fly'
    if (!token || !FIGURE_ROLES.has(it.el.role ?? '')) return null
    if (it.el.fontSize < H * 0.045) return null
    const chars = it.el.text.replace(/\s/g, '').length
    const own = it.el.text.slice(token.start, token.end).replace(/\s/g, '').length
    return own * 2 >= chars ? 'count' : null
  }

  /** the effect and duration of one element by its role and size */
  function effectOf(it: Item): [AnimationEffect, number] {
    const el = it.el
    if (el.type === 'text') {
      if (titleLike(it)) return ['fly-up', cover ? 900 : 700]
      const fig = figure(it)
      if (fig === 'count') return ['count-up', 1200]
      if (fig === 'fly') return ['fly-up', 600]
      switch (el.role) {
        case 'subtitle':
        case 'body':
        case 'list':
          return ['fade', 600]
        case 'quote':
          return ['fade', 900]
        case 'cta':
          return ['zoom', 500]
        case 'heading':
          return mode === 'web' ? ['fly-up', 600] : ['fade', 500]
        case undefined:
          return ['fade', 600]
        default:
          return ['fade', 500]
      }
    }
    if (isRule(it)) {
      const long = ruleLength(it)
      if (!horizontal(it)) return ['fade', 500]
      return long >= W * 0.5 ? ['wipe', 1200] : long >= W * 0.08 ? ['wipe', 700] : ['fade', 400]
    }
    if (el.type === 'chart' || el.role === 'chart') return ['wipe', 1000]
    if (el.type === 'group' && el.role === 'picture') return ['zoom', 700]
    // a group, a card or a panel rises a little where there is room for motion
    if (el.type === 'group') return lively ? ['fly-up', 600] : ['fade', 500]
    if (el.type === 'table' || el.role === 'table') return ['fade', 600]
    if (el.role === 'icon') return ['fade', 400]
    if (el.role === 'logo' || el.role === 'qr')
      return mode === 'logo' ? ['zoom', 600] : ['fade', 500]
    if (isPicture(it)) {
      const share = area(it.box) / pageArea
      if (share >= 0.85) return ['fade', 1400]
      if (it.box.w >= W * 0.9) return ['wipe', 1400]
      const left = it.box.x <= 2
      const right = it.box.x + it.box.w >= W - 2
      // a picture on one side flies in from it (on alternate pages; always on the web)
      if (left !== right && it.box.h >= H * 0.6 && (mode === 'web' || index % 2 === 0))
        return [left ? 'fly-left' : 'fly-right', 1000]
      return ['zoom', share >= 0.15 ? 1000 : 700]
    }
    return lively ? ['fly-up', 600] : ['fade', 500]
  }
  const beat = (it: Item, gap: number): Beat => {
    const [effect, duration] = effectOf(it)
    return { el: it.el, effect, duration, gap }
  }

  let pool = items.filter((it) => !stillByKind(it) || it.el.deco === 'card' || isRail(it))
  /** decoration that moves with a card or a timeline when it sits on one */
  const looseDeco = items.filter(
    (it) =>
      stillByKind(it) &&
      !STILL_ROLES.has(it.el.role ?? '') &&
      it.el.deco !== 'ground' &&
      it.el.deco !== 'texture' &&
      it.el.opacity >= 0.35,
  )

  function isRail(it: Item): boolean {
    if (it.el.role || it.el.type === 'text' || it.el.type === 'image') return false
    const long = Math.max(it.box.w, it.box.h)
    const thin = Math.min(it.box.w, it.box.h)
    const across = it.box.w >= it.box.h ? W : H
    return long >= across * 0.4 && long >= Math.max(thin, 1) * 8
  }

  const blocks: Block[] = []
  const take = (used: Set<Item>) => {
    pool = pool.filter((it) => !used.has(it))
  }

  // ── a logo's mark: its pieces appear together, before the words
  if (mode === 'logo') {
    const mark = [...pool, ...looseDeco].filter(
      (it) =>
        it.el.type !== 'text' &&
        !backdrop(it) &&
        it.el.deco !== 'ground' &&
        it.el.deco !== 'texture',
    )
    if (mark.length) {
      const [effect, duration]: [AnimationEffect, number] =
        mark.length === 1 ? ['zoom', 600] : ['fade', 600]
      blocks.push({
        kind: 'picture',
        box: union(mark.map((m) => m.box)),
        z: Math.min(...mark.map((m) => m.z)),
        beats: mark.map((m) => ({ el: m.el, effect, duration, gap: 0, part: 'mark' as const })),
        large: true,
      })
      const used = new Set(mark)
      take(used)
      for (const m of mark) looseDeco.splice(looseDeco.indexOf(m), 1)
    }
  }

  // ── a timeline: a rail with three or more nodes along it
  let railFlat = true
  {
    let best: { rail: Item[]; clusters: Item[][]; flat: boolean } | null = null
    for (const rail of pool.filter(isRail)) {
      const flat = rail.box.w >= rail.box.h
      const along = (b: Box) => (flat ? cx(b) : cy(b))
      const cross = (b: Box) => (flat ? cy(b) : cx(b))
      const thick = flat ? rail.box.h : rail.box.w
      const pad = Math.max(thick * 0.5, 24)
      const c0 = (flat ? rail.box.y : rail.box.x) - pad
      const c1 = (flat ? rail.box.y + rail.box.h : rail.box.x + rail.box.w) + pad
      const a0 = flat ? rail.box.x : rail.box.y
      const a1 = a0 + (flat ? rail.box.w : rail.box.h)
      const length = a1 - a0
      const inBand = (it: Item) =>
        cross(it.box) >= c0 &&
        cross(it.box) <= c1 &&
        along(it.box) >= a0 - pad &&
        along(it.box) <= a1 + pad
      const parts = [
        rail,
        ...pool.filter((o) => o !== rail && isRail(o) && o.box.w >= o.box.h === flat && inBand(o)),
      ]
      const nodes = [...pool, ...looseDeco]
        .filter(
          (it) =>
            !parts.includes(it) &&
            inBand(it) &&
            Math.max(it.box.w, it.box.h) < length * 0.3 &&
            !HEADLINE_ROLES.has(it.el.role ?? ''),
        )
        .sort((a, b) => along(a.box) - along(b.box))
      const clusters: Item[][] = []
      const near = Math.max(40, (flat ? W : H) * 0.04)
      for (const n of nodes) {
        const last = clusters.at(-1)
        const head = last?.[0]
        if (head && Math.abs(along(n.box) - along(head.box)) <= near) last.push(n)
        else clusters.push([n])
      }
      if (clusters.length >= 3 && (!best || clusters.length > best.clusters.length))
        best = { rail: parts, clusters, flat }
    }
    if (best) {
      const { rail, flat } = best
      const along = (b: Box) => (flat ? cx(b) : cy(b))
      const cross = (b: Box) => (flat ? cy(b) : cx(b))
      const clusters = flat && rtl ? [...best.clusters].reverse() : best.clusters
      const used = new Set<Item>([...rail, ...clusters.flat()])
      const railBox = union(rail.map((r) => r.box))
      const centres = clusters.map((c) => along(union(c.map((n) => n.box))))
      const spacing =
        centres.length > 1 ? Math.abs(centres.at(-1)! - centres[0]!) / (centres.length - 1) : W
      // labels: the content nearest each node across the rail
      const labels = new Map<number, Item[]>()
      const reach = (flat ? H : W) * 0.3
      for (const it of pool) {
        if (used.has(it) || HEADLINE_ROLES.has(it.el.role ?? '') || titleLike(it)) continue
        if (it.el.type === 'shape' && it.el.deco !== 'card') continue
        const size = flat ? it.box.w : it.box.h
        if (size > spacing * 1.5) continue
        const gap = flat
          ? Math.max(railBox.y - (it.box.y + it.box.h), it.box.y - (railBox.y + railBox.h), 0)
          : Math.max(railBox.x - (it.box.x + it.box.w), it.box.x - (railBox.x + railBox.w), 0)
        if (gap > reach) continue
        let k = 0
        centres.forEach((c, i) => {
          if (Math.abs(c - along(it.box)) < Math.abs(centres[k]! - along(it.box))) k = i
        })
        if (Math.abs(centres[k]! - along(it.box)) > spacing * 0.75) continue
        labels.set(k, [...(labels.get(k) ?? []), it])
        used.add(it)
      }
      const railFx: [AnimationEffect, number] = flat ? ['wipe', 1200] : ['fade', 800]
      const beats: Beat[] = rail.map((r) => ({
        el: r.el,
        effect: railFx[0],
        duration: railFx[1],
        gap: 0,
        part: 'rail' as const,
      }))
      railFlat = flat
      clusters.forEach((cluster, k) => {
        const parts = [...cluster].sort((a, b) => a.z - b.z)
        parts.forEach((n, i) =>
          beats.push({
            el: n.el,
            effect: n.el.type === 'text' ? 'fade' : 'zoom',
            duration: 400,
            gap: i ? 60 : k ? 200 : 300,
            part: 'node',
            node: k,
          }),
        )
        const own = (labels.get(k) ?? [])
          .slice()
          .sort(
            (a, b) =>
              (a.el.type === 'shape' ? 0 : 1) - (b.el.type === 'shape' ? 0 : 1) ||
              Math.abs(cross(a.box) - cross(railBox)) - Math.abs(cross(b.box) - cross(railBox)),
          )
        for (const l of own)
          beats.push({ el: l.el, effect: 'fade', duration: 400, gap: 120, part: 'label', node: k })
      })
      // decoration on the rail's nodes moved with them; nothing else on it
      blocks.push({
        kind: 'timeline',
        box: union([...used].map((u) => u.box)),
        z: Math.min(...rail.map((r) => r.z)),
        beats,
      })
      take(used)
    }
  }
  // the rails and decoration nothing took stay still
  pool = pool.filter((it) => !stillByKind(it) || it.el.deco === 'card')

  // ── cards: a shape holding content, with everything on it
  const cards = pool
    .filter(
      (it) =>
        it.el.type === 'shape' &&
        !it.el.role &&
        !isRule(it) &&
        !backdrop(it) &&
        pool.some(
          (o) =>
            o.z > it.z &&
            content(o) &&
            o.el.type !== 'shape' &&
            inside(o.box, it.box) &&
            area(o.box) <= area(it.box) * 1.25,
        ),
    )
    .sort((a, b) => area(a.box) - area(b.box))
  /** the smallest card each item sits on */
  const cardOf = new Map<Item, Item>()
  for (const it of [...pool, ...looseDeco])
    for (const card of cards)
      if (
        card !== it &&
        it.z > card.z &&
        inside(it.box, card.box) &&
        area(it.box) <= area(card.box) * 1.25
      ) {
        cardOf.set(it, card)
        break
      }

  /** blocks of a set of items: stat groups, pictures with captions, single units */
  function group(list: Item[]): Block[] {
    const out: Block[] = []
    const used = new Set<Item>()
    const figures = list.filter((it) => figure(it))
    for (const f of figures) {
      used.add(f)
      const label = list
        .filter(
          (l) =>
            !used.has(l) &&
            l.el.type === 'text' &&
            !figure(l) &&
            ['stat-label', 'label', 'caption'].includes(l.el.role ?? ''),
        )
        .map((l) => {
          const across = overlap(l.box.x, l.box.x + l.box.w, f.box.x, f.box.x + f.box.w)
          const narrow = Math.min(l.box.w, f.box.w)
          const below = l.box.y - (f.box.y + f.box.h)
          const above = f.box.y - (l.box.y + l.box.h)
          const beside = l.box.x - (f.box.x + f.box.w)
          const level = overlap(l.box.y, l.box.y + l.box.h, f.box.y, f.box.y + f.box.h)
          let d = Infinity
          if (across >= narrow * 0.3 && below >= -f.box.h * 0.5 && below <= f.box.h * 1.2)
            d = Math.max(0, below)
          else if (across >= narrow * 0.3 && above >= -4 && above <= f.box.h * 0.6) d = above + 1
          else if (level >= Math.min(l.box.h, f.box.h) * 0.3 && beside >= -4 && beside <= f.box.h)
            d = beside + 2
          return { l, d: d - (l.el.role === 'stat-label' ? 0.5 : 0) }
        })
        .filter((c) => c.d < Infinity)
        .sort((a, b) => a.d - b.d)[0]?.l
      const beats: Beat[] = [{ ...beat(f, 0), part: 'figure' }]
      if (label) {
        used.add(label)
        beats.push({ ...beat(label, 300), effect: 'fade', duration: 500, part: 'label' })
      }
      out.push({ kind: 'stat', box: union([f.box, ...(label ? [label.box] : [])]), z: f.z, beats })
    }
    for (const p of list.filter((it) => !used.has(it) && isPicture(it))) {
      used.add(p)
      const large = area(p.box) >= pageArea * 0.15
      out.push({ kind: 'picture', box: p.box, z: p.z, beats: [beat(p, 0)], large })
    }
    for (const it of list) {
      if (used.has(it)) continue
      // shapes that are neither rules nor cards hold nothing: tiny ornaments stay still
      if (it.el.type === 'shape' && !isRule(it)) continue
      if (it.el.type === 'line' && !isRule(it)) continue
      const b = beat(it, 0)
      if (presenting && it.el.type === 'text') {
        const listed = it.el.role === 'list' || (it.el.listStyle && it.el.listStyle !== 'none')
        const n = paragraphs(it.el).length
        if (listed && n >= 2 && n <= 5)
          Object.assign(b, { effect: 'fade', duration: 400, byParagraph: true })
      }
      const kind: BlockKind = titleLike(it)
        ? 'title'
        : it.el.type === 'group' && it.el.role === 'item'
          ? 'item'
          : 'unit'
      out.push({ kind, box: it.box, z: it.z, beats: [b] })
    }
    return out
  }

  /** a card's block: the card, its decoration with it, its content in reading order */
  function cardBlock(card: Item): Block {
    const members = [...pool, ...looseDeco].filter((it) => cardOf.get(it) === card)
    const deco = members.filter(
      (it) => stillByKind(it) || (it.el.type === 'shape' && !cards.includes(it) && !isRule(it)),
    )
    const own = members.filter((it) => !deco.includes(it))
    const nested = own.filter((it) => cards.includes(it)).map(cardBlock)
    const inner = [...nested, ...group(own.filter((it) => !cards.includes(it)))]
    const first: Beat = { ...beat(card, 0), part: 'card' }
    const beats: Beat[] = [
      first,
      ...deco.map((d) => ({ ...first, el: d.el, gap: 0, part: 'deco' as const })),
    ]
    for (const b of readingOrder(inner))
      b.beats.forEach((x, i) => beats.push({ ...x, gap: i ? x.gap : 100 }))
    const large = inner.some((b) => b.large)
    for (const m of members) pool = pool.filter((p) => p !== m)
    // a card of words is a data group; a frame round a picture is the picture
    const words = members.some((m) => m.el.type === 'text' || m.el.type === 'group')
    return { kind: words ? 'card' : 'picture', box: card.box, z: card.z, beats, large }
  }
  const topCards = cards.filter((c) => !cardOf.has(c))
  for (const card of topCards) blocks.push(cardBlock(card))
  take(new Set([...cards, ...cardOf.keys()]))
  blocks.push(...group(pool))

  // ── a caption follows the picture, item or card it sits under or over (not a large
  // picture, which plays first: its caption is read in its place); a chart's small value
  // and axis labels follow their bar
  const isChart = (b: Block) => b.beats[0]!.el.role === 'chart' || b.beats[0]!.el.type === 'chart'
  for (const c of [...blocks]) {
    const el = c.beats[0]!.el
    if (c.beats.length !== 1 || el.type !== 'text') continue
    const caption = c.kind === 'unit' && el.role === 'caption'
    const small =
      el.fontSize < H * 0.06 && ['stat', 'label', 'caption', 'date'].includes(el.role ?? '')
    if (!caption && !small) continue
    const host = blocks.find(
      (h) =>
        !h.large &&
        h !== c &&
        ((caption && ['picture', 'item', 'card'].includes(h.kind)) || (small && isChart(h))) &&
        overlap(c.box.x, c.box.x + c.box.w, h.box.x, h.box.x + h.box.w) >= c.box.w * 0.5 &&
        (Math.abs(c.box.y - (h.box.y + h.box.h)) <= h.box.h * 0.25 ||
          Math.abs(h.box.y - (c.box.y + c.box.h)) <= h.box.h * 0.25),
    )
    if (!host) continue
    host.beats.push({ ...c.beats[0]!, gap: 300, part: 'caption' })
    host.box = union([host.box, c.box])
    blocks.splice(blocks.indexOf(c), 1)
  }

  // ── reading order: cut the page at its widest gaps, across first on a tie
  function readingOrder(list: Block[]): Block[] {
    if (list.length <= 1) return list
    // the gaps along one axis; the page is cut at those at least half as wide as the widest
    const bands = (horizontalCut: boolean) => {
      const start = (b: Block) => (horizontalCut ? b.box.y : b.box.x)
      const end = (b: Block) => (horizontalCut ? b.box.y + b.box.h : b.box.x + b.box.w)
      const sorted = [...list].sort((a, b) => start(a) - start(b))
      const runs: { items: Block[]; end: number; gap: number }[] = []
      for (const b of sorted) {
        const last = runs.at(-1)
        if (last && start(b) < last.end - 2) {
          last.items.push(b)
          last.end = Math.max(last.end, end(b))
        } else runs.push({ items: [b], end: end(b), gap: last ? start(b) - last.end : 0 })
      }
      const widest = Math.max(0, ...runs.map((r) => r.gap))
      const groups: Block[][] = []
      for (const r of runs)
        if (groups.length && r.gap < widest / 2) groups.at(-1)!.push(...r.items)
        else groups.push([...r.items])
      return { groups, widest }
    }
    const across = bands(true)
    const down = bands(false)
    if (across.groups.length > 1 && (down.groups.length < 2 || across.widest >= down.widest))
      return across.groups.flatMap(readingOrder)
    if (down.groups.length > 1) {
      // two columns of blocks set in a zigzag (each lower than the last, side to side) read
      // top to bottom
      const byTop = [...list].sort((a, b) => a.box.y - b.box.y)
      const side = (b: Block) => down.groups.findIndex((g) => g.includes(b))
      if (
        down.groups.length === 2 &&
        list.length >= 4 &&
        byTop.every((b, i) => i === 0 || side(b) !== side(byTop[i - 1]!))
      )
        return byTop
      const cols = rtl ? [...down.groups].reverse() : down.groups
      return cols.flatMap(readingOrder)
    }
    // overlapping blocks: the lower one first (a bar's track before its bar)
    const stacked = (a: Block, b: Block) =>
      overlap(a.box.x, a.box.x + a.box.w, b.box.x, b.box.x + b.box.w) *
        overlap(a.box.y, a.box.y + a.box.h, b.box.y, b.box.y + b.box.h) >
      Math.min(area(a.box), area(b.box)) * 0.5
    // side by side (a row, or bars along an axis): the axis first, then across
    const level = (a: Block, b: Block) =>
      overlap(a.box.y, a.box.y + a.box.h, b.box.y, b.box.y + b.box.h) >=
      Math.min(a.box.h, b.box.h) * 0.5
    const thin = (b: Block) => Math.min(b.box.w, b.box.h) <= 12
    return [...list].sort(
      (a, b) =>
        (stacked(a, b) ? a.z - b.z : 0) ||
        (level(a, b)
          ? Number(thin(b)) - Number(thin(a)) ||
            (rtl ? cx(b.box) - cx(a.box) : cx(a.box) - cx(b.box))
          : cy(a.box) - cy(b.box)),
    )
  }

  const large = blocks.filter((b) => b.large).sort((a, b) => area(b.box) - area(a.box))
  const ordered = readingOrder(blocks.filter((b) => !b.large))
  if (notes)
    [...large, ...ordered].forEach((b, unit) => {
      for (const x of b.beats)
        notes.set(x.el.id, {
          block: b.kind,
          unit,
          ...(x.part ? { part: x.part } : {}),
          ...(b.large ? { large: true } : {}),
          ...(b.kind === 'timeline' ? { flat: railFlat } : {}),
          ...(x.node !== undefined ? { node: x.node } : {}),
        })
    })

  // ── clicks: data groups one click each, or one per band, three at most
  let clickGroups: Block[][] = []
  if (presenting && page.role !== 'title' && page.role !== 'section') {
    // a figure is a data group when it is large (a chart's value labels play with the chart)
    const data = ordered.filter(
      (b) =>
        b.kind === 'card' ||
        b.kind === 'item' ||
        (b.kind === 'stat' &&
          b.beats[0]!.el.type === 'text' &&
          b.beats[0]!.el.role === 'stat' &&
          b.beats[0]!.el.fontSize >= H * 0.06),
    )
    if (data.length >= 2 && data.length <= 3) clickGroups = data.map((b) => [b])
    else if (data.length >= 4) {
      const rows: Block[][] = []
      for (const b of [...data].sort((a, c) => a.box.y - c.box.y)) {
        const row = rows.find((r) =>
          r.some((o) => overlap(o.box.y, o.box.y + o.box.h, b.box.y, b.box.y + b.box.h) > 0),
        )
        if (row) row.push(b)
        else rows.push([b])
      }
      if (rows.length <= 3) clickGroups = rows.map((r) => ordered.filter((b) => r.includes(b)))
    }
    // a short list is revealed point by point when nothing else waits for a click
    if (!clickGroups.length) {
      const list = ordered.find((b) => b.beats.length === 1 && b.beats[0]!.byParagraph)
      const el = list?.beats[0]!.el
      if (list && el?.type === 'text' && paragraphs(el).length <= 3) list.beats[0]!.clicks = true
    }
  }
  const clicked = new Set(clickGroups.flat())

  // ── the automatic sequence
  const auto: Beat[] = []
  large.forEach((b, i) =>
    b.beats.forEach((x, j) => auto.push({ ...x, gap: j ? x.gap : i ? 200 : 0 })),
  )
  let last: Block | null = null
  for (const b of ordered) {
    if (clicked.has(b) || b.beats[0]!.clicks) continue
    let gap = 0
    if (last)
      gap =
        last.kind === 'title'
          ? 250
          : ['stat', 'card', 'timeline', 'item'].includes(last.kind)
            ? 200
            : overlap(last.box.y, last.box.y + last.box.h, b.box.y, b.box.y + b.box.h) > 0
              ? 120
              : 150
    else if (large.length) gap = 300
    b.beats.forEach((x, j) => auto.push({ ...x, gap: j ? x.gap : gap }))
    last = b
  }
  const listClicks = ordered.filter((b) => b.beats[0]!.clicks)

  // the app's quiet motion, the logo's quick one
  const tune = (b: Beat): Beat => {
    if (mode === 'app')
      return {
        ...b,
        effect: b.effect === 'count-up' ? b.effect : 'fade',
        duration: Math.min(b.duration, 400),
        gap: Math.round(b.gap * 0.6),
      }
    if (mode === 'logo') return { ...b, duration: Math.min(b.duration, 700) }
    return b
  }
  let seq = auto.map(tune)
  const endOf = (beats: Beat[]) => {
    let t = 0
    let end = 0
    let tail = 0
    for (const b of beats) {
      t += b.gap
      end = Math.max(end, t + b.duration)
      if (b.byParagraph && b.el.type === 'text') tail += (paragraphs(b.el).length - 1) * b.duration
    }
    return end + tail
  }
  // ── within the budget: delays scaled down, 40 ms at least
  const budget = BUDGET[mode]
  if (endOf(seq) > budget) {
    const base = seq
    for (let f = 0.9; f > 0.05; f *= 0.9) {
      seq = base.map((b) => ({ ...b, gap: b.gap ? Math.max(40, Math.round(b.gap * f)) : 0 }))
      if (endOf(seq) <= budget) break
    }
  }

  // ── orders: the automatic steps, then one per click
  const planned = new Map<string, ElementAnimation>()
  let order = nextFreeOrder(page.elements)
  for (const b of seq)
    planned.set(b.el.id, {
      effect: b.effect,
      duration: b.duration,
      delay: b.gap,
      trigger: 'auto',
      order: order++,
      ...(b.byParagraph ? { byParagraph: true } : {}),
    })
  for (const clickGroup of clickGroups) {
    const at = order++
    clickGroup.forEach((b, i) =>
      b.beats.map(tune).forEach((x, j) =>
        planned.set(x.el.id, {
          effect: x.effect,
          duration: x.duration,
          delay: j ? x.gap : i ? 150 : 0,
          trigger: 'click',
          order: at,
        }),
      ),
    )
  }
  for (const b of listClicks) {
    const x = tune(b.beats[0]!)
    planned.set(x.el.id, {
      effect: x.effect,
      duration: x.duration,
      delay: 0,
      trigger: 'click',
      order: order++,
      byParagraph: true,
    })
  }

  const apply = (els: CanvasElement[]): CanvasElement[] =>
    els.map((el) => {
      const animation = planned.get(el.id)
      const next = animation ? { ...el, animation } : el
      return next.type === 'group' ? { ...next, children: apply(next.children) } : next
    })
  const out: Page = { ...page, elements: apply(page.elements) }

  // ── the page: its transition and, in a video, its time
  if (!out.transition && (mode === 'presentation' || mode === 'video'))
    out.transition =
      index === 0
        ? { effect: 'fade', duration: 900 }
        : { effect: index % 2 ? 'push' : 'fade', duration: 700 }
  if (!out.transition && mode === 'app') out.transition = { effect: 'fade', duration: 300 }
  if (mode === 'video' && out.advanceAfter === undefined) {
    const words = wordCount(allText)
    const reading = Math.min(8000, Math.max(2500, words * 250))
    out.advanceAfter = Math.round((endOf(seq) + reading) / 100) * 100
  }
  return out
}

/** the next free play order on a page, group children included */
function nextFreeOrder(els: readonly CanvasElement[]): number {
  let max = -1
  const walk = (list: readonly CanvasElement[]) => {
    for (const el of list) {
      for (const a of effectsOf(el)) max = Math.max(max, a.order)
      if (el.type === 'group') walk(el.children)
    }
  }
  walk(els)
  return max + 1
}
