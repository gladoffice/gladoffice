// SPDX-License-Identifier: Apache-2.0
// The scroll half of batch 3 compiled (docs/spec/motion.md, 9.11): each scroll step's
// window, pin, stick, count or colour, and the page's pins, for the scroll module
// (scroll.ts) and the sampler.
import type { CanvasElement, ElementAnimation, Page } from '../types'
import { valueFrames } from './countup'
import { effectOf } from './effects/index'
import { trackOverflow } from './effects/h-scroll'
import { strokeOf } from './parts'
import type { Pin } from './scroll'
import type { Step, TimelineContext, compileEffect as Compile } from './timeline'

/** the scroll effects the scroll module plays (scroll parallax stays with the hooks) */
export const SCRUBBED = new Set<string>([
  'scroll-scrub',
  'pin-scrub',
  'sticky-stack',
  'h-scroll',
  'fixed-backdrop',
  'scroll-theme',
  'scroll-fade',
  'scroll-value',
])

/** a scroll step, its element and its effect, before compiling */
export interface ScrubSource {
  step: Step
  el: CanvasElement
  a: ElementAnimation
}

/** an element's box in page px, and the groups it is in (outermost first) */
interface PageBox {
  x: number
  y: number
  width: number
  height: number
  parents: string[]
}

/** every element's box on the page (a group's children are placed in their group) */
export function absoluteBoxes(page: Page): Map<string, PageBox> {
  const out = new Map<string, PageBox>()
  const walk = (els: CanvasElement[], dx: number, dy: number, parents: string[]) => {
    for (const el of els) {
      out.set(el.id, { x: el.x + dx, y: el.y + dy, width: el.width, height: el.height, parents })
      if (el.type === 'group') walk(el.children, el.x + dx, el.y + dy, [...parents, el.id])
    }
  }
  walk(page.elements, 0, 0, [])
  return out
}

type Band = { id?: string; top: number; height: number }

/** a colour a page can take by scroll */
const hex = /^#[0-9a-f]{3}([0-9a-f]{3})?$/i

/** the point of a band's passage `s` (0: its top at the viewport's bottom; 1: its bottom at the top) */
const passage = (band: Band, s: number): [number, number] => [band.top + s * band.height, s - 1]

/**
 * The scroll module's steps and the page's pins (docs/spec/motion.md, 9.11), compiled for
 * the page's size and seed; each step keeps its element and effect.
 */
export function scrubPlan(
  page: Page,
  sources: ScrubSource[],
  ctx: TimelineContext,
  boxes: Map<string, PageBox>,
  compile: typeof Compile,
): { scrub: Step[]; pins: Pin[] } {
  if (!sources.length) return { scrub: [], pins: [] }
  const sections = page.elements.filter((s) => s.role === 'section' && !s.hidden)
  const boxOf = (el: CanvasElement) => boxes.get(el.id) ?? { ...el, parents: [] }
  /** the smallest section holding the box's centre, else the box itself */
  const bandOf = (box: Pick<PageBox, 'y' | 'height'> & { id?: string }): Band => {
    const mid = box.y + box.height / 2
    const s = sections
      .filter((x) => x.y <= mid && x.y + x.height >= mid)
      .sort((x, y) => x.height - y.height)[0]
    return s
      ? { id: s.id, top: s.y, height: s.height }
      : { id: box.id, top: box.y, height: box.height }
  }
  const unit = ctx.width / 1440
  const params = (a: ElementAnimation) => ({ ...effectOf(a.effect).params, ...a.params })
  /** the effect compiled for the element where it is on the page */
  const compiled = (a: ElementAnimation, el: CanvasElement) =>
    compile(a, { ...el, ...boxOf(el) }, ctx, {
      text: el.type === 'text' ? el.text : undefined,
      // a scrubbed draw-on draws by the stroke's length on the page, as an entrance does
      ...strokeOf(el),
    })

  // ── pins: pinned sections, then the bands of horizontal tracks
  const pins: (Pin & { track?: ScrubSource })[] = []
  for (const src of sources)
    if (src.a.effect === 'pin-scrub' && src.el.type === 'group') {
      const b = boxOf(src.el)
      const length = Number(params(src.a).length)
      if (length > 0) pins.push({ id: src.el.id, top: b.y, height: b.height, d: 0, dv: length })
    }
  for (const src of sources)
    if (src.a.effect === 'h-scroll') {
      const b = boxOf(src.el)
      const d = trackOverflow({
        box: { ...b, rotation: 0 },
        page: { width: ctx.width, height: ctx.height },
      })
      const band = bandOf({ ...b, id: src.el.id })
      if (!d || pins.some((p) => p.id === band.id)) continue
      pins.push({ id: band.id ?? src.el.id, top: band.top, height: band.height, d, dv: 0 })
    }
  pins.sort((x, y) => x.top - y.top)
  // sticking elements keep up with the viewport by themselves
  const sticking = new Set(
    sources
      .filter((s) => s.a.effect === 'fixed-backdrop' || s.a.effect === 'sticky-stack')
      .map((s) => s.el.id),
  )
  /**
   * The elements a pin carries (docs/spec/motion.md, 9.24): at any depth, each one that
   * starts below its section (not its parts), and each one reaching below it from above
   * (a page-tall frame); a group reaching below it is not moved, its children are looked at.
   */
  const carried = (p: Pin) => {
    const end = p.top + p.height
    const out: string[] = []
    const walk = (els: CanvasElement[]) => {
      for (const el of els) {
        const b = boxOf(el)
        if (el.hidden || el.id === p.id || b.y + b.height <= end) continue
        if (el.type === 'group' && b.y < end) walk(el.children)
        else if (!sticking.has(el.id)) out.push(el.id)
      }
    }
    walk(page.elements)
    return out
  }
  const out: Pin[] = pins.map((p) => ({ ...p, below: carried(p) }))
  /** the pin holding an element: its section is one of the element's groups, or the element */
  const pinOf = (id: string) => {
    const parents = boxes.get(id)?.parents ?? []
    const i = out.findIndex((p) => p.id === id || parents.includes(p.id))
    return i < 0 ? undefined : i
  }

  // ── sticky stacks: each band's cards in order down the page
  const cards = new Map<string, ScrubSource[]>()
  for (const src of sources)
    if (src.a.effect === 'sticky-stack') {
      const key = bandOf({ ...boxOf(src.el), id: src.el.id }).id ?? src.el.id
      cards.set(key, [...(cards.get(key) ?? []), src])
    }
  for (const list of cards.values()) list.sort((x, y) => boxOf(x.el).y - boxOf(y.el).y)

  const scrub: Step[] = []
  const themes: Step[] = []
  for (const src of sources) {
    const { step, el, a } = src
    const box = boxOf(el)
    const band = bandOf({ ...box, id: el.id })
    const p = params(a)
    const pin = pinOf(el.id)
    const s: Step = { ...step, kind: 'scroll', rm: 'none' }
    /** a window on a section the element is placed outside of names it (flow-scroll.ts) */
    const onBand = () => {
      if (band.id && band.id !== el.id && !box.parents.includes(band.id)) s.sec = band.id
    }
    switch (a.effect) {
      case 'pin-scrub':
        continue
      case 'scroll-scrub': {
        // `from` and `to` are the window; the effect's own parameters are the others, and
        // those written `of.` and their name (`of.from`: a wipe's side) (docs/spec/motion.md, 9.24)
        const { of: _of, from: _from, to: _to, ...rest } = a.params ?? {}
        const own = Object.fromEntries(
          Object.entries(rest).map(([k, v]) => [k.replace(/^of\./, ''), v]),
        )
        const of = String(p.of)
        const kind = effectOf(of).kind
        const playable = kind === 'entrance' || kind === 'emphasis' || kind === 'path'
        let c = compiled({ ...a, effect: (playable ? of : 'fade') as never, params: own }, el)
        // an effect that plays only through the runtime pieces scrubs as a fade
        if (!c.kf?.length && !c.parts?.length)
          c = compiled({ ...a, effect: 'fade', params: {} }, el)
        const { seg: _s, mask: _m, ov: _o, sty: _y, pieces: _p, reps: _r, ...look } = c
        Object.assign(s, look, { kind: 'scroll', rm: 'none' })
        const from = Number(p.from)
        const to = a.params?.to === undefined && pin !== undefined ? 1 : Number(p.to)
        // a first slice plays while the section comes in, so it never arrives empty (9.19)
        if (p.over === 'page') Object.assign(s, { over: 'page', w: [0, 0, ctx.height, -1] })
        else if (pin !== undefined) Object.assign(s, { pin, w: [from, from > 0 ? 0 : -1, to, 0] })
        else {
          s.w = [...passage(band, from), ...passage(band, to)] as Step['w']
          onBand()
        }
        break
      }
      case 'h-scroll': {
        const i = out.findIndex((x) => x.id === (band.id ?? el.id))
        if (i < 0) continue
        Object.assign(s, compiled(a, el), { kind: 'scroll', rm: 'none', pin: i, w: [0, 0, 1, 0] })
        if (!s.kf?.length) continue
        break
      }
      case 'sticky-stack': {
        const list = cards.get(band.id ?? el.id) ?? [src]
        const i = list.indexOf(src)
        const gap = Number(p.gap) * unit
        const off = gap * i
        const end = band.top + band.height
        s.stick = [box.y - off, box.y - off + Math.max(0, end - (box.y + box.height))]
        const next = list[i + 1]
        if (next) {
          // covered while the next card comes from the viewport's bottom to its place
          const ny = boxOf(next.el).y
          Object.assign(s, compiled(a, el), { kind: 'scroll', rm: 'none' })
          s.w = [ny, -1, ny - gap * (i + 1), 0]
        }
        break
      }
      case 'fixed-backdrop': {
        const whole = p.span !== 'section'
        const span: Band = whole ? { top: 0, height: ctx.height } : band
        const travel = span.top + span.height - (box.y + box.height)
        // a backdrop as tall as the page stays on the screen to the page's end, where the
        // page's frame clips it (docs/spec/motion.md, 9.24)
        if (travel <= 0 && !whole) continue
        s.stick = [span.top, span.top + (travel > 0 ? travel : span.height)]
        break
      }
      case 'scroll-theme': {
        const color = typeof p.color === 'string' ? p.color : ''
        if (!hex.test(color)) continue
        // its window: blending over the half viewport before the section's top reaches
        // the viewport's centre, taken at its end
        s.w = [box.y, -1, box.y, -0.5]
        s.color = color
        if (p.blend) s.blend = true
        themes.push(s)
        continue
      }
      case 'scroll-fade':
        Object.assign(s, compiled(a, el), { kind: 'scroll', rm: 'none' })
        s.w = [band.top, 0, band.top, Number(p.over)]
        onBand()
        break
      case 'scroll-value': {
        if (el.type !== 'text') continue
        const count = valueFrames(el.text, p.from as number | string, 121)
        if (!count) continue
        s.count = count
        if (pin !== undefined) Object.assign(s, { pin, w: [0, 0, 1, 0] })
        else if (p.over === 'page') {
          s.w = [0, 0, ctx.height, -1]
          s.count.over = 'page'
        } else {
          s.w = [...passage(band, 0), ...passage(band, 1)] as Step['w']
          onBand()
        }
        break
      }
      default:
        continue
    }
    scrub.push(s)
  }
  themes.sort((x, y) => x.w![0] - y.w![0])
  // the first colour blends from the page's own (docs/spec/motion.md, 9.24): the page's
  // colour is a theme of its own from the start
  const first = themes[0]
  if (first?.blend && typeof page.background === 'string' && hex.test(page.background))
    themes.unshift({
      ...first,
      w: [-1e6, -1, -1e6, -0.5],
      color: page.background,
      blend: undefined,
    })
  return { scrub: [...scrub, ...themes], pins: out }
}
