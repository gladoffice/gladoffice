// SPDX-License-Identifier: Apache-2.0
// The panels of a website page whose columns leave them at a breakpoint
// (docs/spec/auto-layout.md, A panel follows its column).
import type { CanvasElement, GroupElement, Insets, Page, ShapeElement } from '../../types'
import { backdropOf, placedElements } from '../../utils/scheme'
import { isPlainColor } from '../../text/runs'
import { effectiveElement, overrideAt, type Width } from '../../layout/breakpoints'
import { groundOf } from '../../components/responsive/frame'

const walkGroups = (els: CanvasElement[], fn: (g: GroupElement) => void) => {
  for (const e of els)
    if (e.type === 'group') {
      fn(e)
      walkGroups(e.children, fn)
    }
}

/** some text shows in these elements */
const hasText = (els: CanvasElement[]): boolean =>
  els.some(
    (e) =>
      !e.hidden &&
      ((e.type === 'text' && !!e.text.trim()) || (e.type === 'group' && hasText(e.children))),
  )

/** a row in this frame (itself included) turns into a column at `bp` */
function stacks(f: GroupElement, bp: Width): boolean {
  let out = false
  walkGroups([f], (g) => {
    if (
      g.autoLayout?.direction === 'row' &&
      effectiveElement(g, bp).autoLayout?.direction === 'column'
    )
      out = true
  })
  return out
}

/** shapes that fill their box: stacked text would run off the edge of a slanted or round one */
const BOXES = new Set(['rect', 'rounded-rect', 'ticket'])

/**
 * A panel's distances from its frame's edges (px) at `bp`: as designed while the frame's
 * padding holds them, else what the padding leaves beside the room its content had on it.
 */
function insetsAt(d: CanvasElement, f: GroupElement, flow: CanvasElement[], bp: Width): Insets {
  const p = effectiveElement(f, bp).autoLayout!.padding
  const at = (inset: number, pad: number, room: number) =>
    inset <= pad ? inset : Math.max(0, pad - Math.max(0, room))
  const side = Math.min(...flow.flatMap((c) => [c.x - d.x, d.x + d.width - c.x - c.width]))
  const above = Math.min(...flow.map((c) => c.y)) - d.y
  const below = d.y + d.height - Math.max(...flow.map((c) => c.y + c.height))
  return {
    t: at(d.y, p.t, above),
    r: at(f.width - d.x - d.width, p.r, side),
    b: at(f.height - d.y - d.height, p.b, below),
    l: at(d.x, p.l, side),
  }
}

/**
 * A panel, and per width what becomes of it: `breaks`, it is left out and what is drawn on it
 * (`held`) takes its colour; `insets`, it stays, that far from its frame's edges.
 */
interface LeftPanel {
  panel: ShapeElement
  held: CanvasElement[]
  breaks: boolean[]
  insets: (Insets | null)[]
}

/**
 * A panel follows its column (QA scan 3 and 4, E10): a shape in a solid colour placed
 * behind some of a frame's (or the page's) columns that is hidden, or (narrower than its
 * frame) whose row stacks, at a breakpoint leaves the texts drawn on it on another ground
 * there. From that breakpoint the columns (and loose texts) drawn wholly on it each draw its
 * colour (a ground of their own, in its colours in either scheme) and the panel is left out.
 * A frame with a ground of its own is on that ground: the search stops there. The nearest
 * panel claims a column first (a deeper frame's panel paints over a shallower one's).
 * A box (BOXES) under all that its frame holds in flow (a card's paper inside its border)
 * stays where the row stacks.
 * `widths`: the desktop first.
 */
export function leftPanels(page: Page, designWidth: number, widths: Width[]): LeftPanel[] {
  const out: LeftPanel[] = []
  const frames: GroupElement[] = [
    {
      id: '',
      width: designWidth,
      autoLayout: page.autoLayout,
      children: page.elements,
    } as unknown as GroupElement,
  ]
  walkGroups(page.elements, (g) => {
    if (g.autoLayout) frames.push(g)
  })
  const claimed = new Set<string>()
  // what each element is drawn on (the panel itself, or something nearer: a card's ground)
  const all = placedElements(page.elements)
  const at = new Map(all.map((q, i) => [q.el, i]))
  const drawnOn = (c: CanvasElement) => backdropOf(all, at.get(c)!)
  for (const f of frames.reverse()) {
    for (const d of f.children) {
      if (d.type !== 'shape' || !d.layout?.absolute || d.hidden) continue
      if (
        !isPlainColor(d.fill) ||
        /^transparent$/i.test(d.fill) ||
        (d.fillImage && !d.fillImage.texture)
      )
        continue
      const hidden = widths.map((bp, i) => !!i && !!overrideAt(d.responsive, bp).hidden)
      const narrow = widths.map(
        (bp, i) => !!i && !hidden[i] && d.width < f.width - 2 && stacks(f, bp),
      )
      if (![...hidden, ...narrow].some(Boolean)) continue
      // across within the panel, and most of its height on it (a column may start a little
      // above the panel's top)
      const inside = (x: number, y: number, c: CanvasElement) =>
        x >= d.x - 4 &&
        x + c.width <= d.x + d.width + 4 &&
        Math.min(y + c.height, d.y + d.height) - Math.max(y, d.y) >= 0.6 * c.height
      const flow = f.children.filter((c) => !c.layout?.absolute && !c.hidden)
      const whole =
        !!f.id &&
        !d.rotation &&
        BOXES.has(d.shapeId) &&
        !!flow.length &&
        flow.every(
          (c) => inside(c.x, c.y, c) && c.y >= d.y - 4 && c.y + c.height <= d.y + d.height + 4,
        )
      const insets = widths.map((bp, i) => (whole && narrow[i] ? insetsAt(d, f, flow, bp) : null))
      const breaks = widths.map((_, i) => hidden[i]! || (narrow[i]! && !whole))
      /** every text in flow among `els` is drawn on the panel */
      const allOn = (els: CanvasElement[]): boolean =>
        els.every(
          (c) =>
            c.layout?.absolute ||
            c.hidden ||
            (c.type === 'text'
              ? !c.text.trim() || drawnOn(c) === d
              : c.type !== 'group' || allOn(c.children)),
        )
      const held: CanvasElement[] = []
      const find = (els: CanvasElement[], ox: number, oy: number) => {
        for (const c of els) {
          if (c.layout?.absolute || c.hidden || claimed.has(c.id)) continue
          if (
            c.type === 'text' &&
            c.text.trim() &&
            inside(ox + c.x, oy + c.y, c) &&
            drawnOn(c) === d
          )
            held.push(c)
          if (c.type !== 'group' || !c.autoLayout || groundOf(c)) continue
          const x = ox + c.x
          const y = oy + c.y
          if (inside(x, y, c) && hasText(c.children) && allOn(c.children)) held.push(c)
          else find(c.children, x, y)
        }
      }
      if (breaks.some(Boolean)) find(f.children, 0, 0)
      if (!held.length && !insets.some(Boolean)) continue
      for (const c of held) claimed.add(c.id)
      out.push({ panel: d, held, breaks, insets })
    }
  }
  return out
}

/** The style of a panel's colour drawn behind `c`, one of its `held`, hidden till it leaves. */
export function heldGround(panel: ShapeElement, c: CanvasElement): string {
  // a text at the very edge of its ground looks cut off
  const pad = c.type === 'group' && effectiveElement(c, 'phone').autoLayout?.padding
  const bare = !(pad && pad.l && pad.r)
  // under a text's letters: behind its content, in the text's own layer (z-index 1)
  const under = c.type === 'text' ? ';z-index:-1' : ''
  return `display:none;position:absolute;inset:${bare ? '-6px -12px' : '0'};pointer-events:none;background-color:${panel.fill}${under}`
}
