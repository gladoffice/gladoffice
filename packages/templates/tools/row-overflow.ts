// SPDX-License-Identifier: MIT
// Boxes that run out of their row in the desktop range (docs/spec/auto-layout.md, The desktop
// range): between 1024 px and the design width the padding and gaps shrink but fixed sizes do
// not, so a row of fixed-width boxes that fills the design's content width pushes its last box
// past the window or out of its row. The layout engine the editor and the CSS export share
// (`resolveLayout`) places every element at 1024, 1280 and 1366 px; an element that sticks out
// of its parent or the window further than it does at the design width is reported. Widths do
// not depend on how a text measures, so the check is exact across languages; a bleed the design
// draws on purpose sticks out as far at the design width and is not reported.
// usage: bun tools/row-overflow.ts [ids...] [--json out.json]
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { estimateTextHeight } from '@gladoffice/artboard/layout/cut'
import { hostedWidth } from '@gladoffice/fonts/hosted'
import { isRtlDocument } from '@gladoffice/artboard/layout/direction'
import { resolveLayout, type MeasureText, type Resolved } from '@gladoffice/artboard/layout/resolve'
import type {
  CanvasElement,
  GroupElement,
  Page,
  Template,
  TextElement,
} from '@gladoffice/artboard/types'

const TEMPLATES_DIR =
  process.env.TEMPLATES_DIR ?? fileURLToPath(new URL('../templates', import.meta.url))

/** the desktop widths checked: the small laptop, the common laptop and the wide one */
export const OVERFLOW_WIDTHS = [1024, 1280, 1366]
/** less than this is the layout's rounding */
const TOL = 3

/** the editor's stored measure (components/responsive/measure.ts): stored heights where they fit */
const measure: MeasureText = (el, width, fontSize) =>
  Math.abs(width - el.width) < 0.5 && fontSize === el.fontSize
    ? el.height
    : estimateTextHeight(el, width, fontSize)

export interface RowOverflow {
  page: string
  id: string
  type: CanvasElement['type']
  /** the viewport width */
  width: number
  /** past the window, or out of its parent group (clipped by its row) */
  past: 'viewport' | 'row'
  /** the parent the element runs out of */
  parent?: string
  /** how far it sticks out, px */
  by: number
}

/** a box as drawn: a turned element covers its turned bounds, about its centre */
function drawn(b: Resolved, rotation: number | undefined): Resolved {
  const r = ((rotation ?? 0) * Math.PI) / 180
  if (!r || Math.abs(Math.sin(r)) < 1e-6) return b
  const w = Math.abs(b.width * Math.cos(r)) + Math.abs(b.height * Math.sin(r))
  return { ...b, x: b.x + b.width / 2 - w / 2, width: w }
}

/** how far a box sticks out of [left, right] */
const outside = (b: Resolved, left: number, right: number) =>
  Math.max(0, b.x + b.width - right) + Math.max(0, left - b.x)

/** the width a text gives way to in a row (the export's `min-width: min-content`): its longest word, estimated */
function minContent(el: TextElement, size: number): number {
  const latin = (0.55 * size * hostedWidth(el.fontFamily, el.fontStretch)) / 100
  const advance = (ch: string) =>
    (/[\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(ch) ? size : latin) + (el.letterSpacing || 0)
  let widest = 0
  for (const word of el.text.split(/\s+/)) {
    let w = 0
    for (const ch of word) w += advance(ch)
    widest = Math.max(widest, w)
  }
  return widest
}

/**
 * Elements whose box at `width` sticks out of the window, or (in the flow) out of their
 * auto-layout parent, further than at the design width: one line for the outermost element
 * of each run. Skips hidden elements, a swipe row's cards (the row scrolls), the content of
 * scaled art (it scales with its group) and a row its fixed texts make fit: the export lets a
 * fixed text in a row give way down to its longest word (html/flow.ts).
 */
export function pageOverflows(
  page: Page,
  designWidth: number,
  width: number,
  rtl: boolean,
  designHeight?: number,
): RowOverflow[] {
  if (!page.autoLayout) return []
  const at = (w: number) =>
    resolveLayout(page, w, measure, { designWidth, designHeight, rtl }).boxes
  const now = at(width)
  const design = at(designWidth)
  const k = Math.max(0.7, Math.min(1, width / designWidth))
  const out: RowOverflow[] = []
  /** how far a row's flow runs past its content box at this width, less what its texts give */
  const rowExcess = (g: GroupElement): number => {
    const al = g.autoLayout
    const box = now.get(g.id)
    if (!al || al.direction !== 'row' || al.wrap || al.swipe || !box) return 0
    const flow = g.children.filter((c) => {
      const b = now.get(c.id)
      return b && !b.hidden && !c.layout?.absolute && c.layout?.pin !== 'stay'
    })
    const pad = al.padding ?? { t: 0, r: 0, b: 0, l: 0 }
    let used = Math.max(0, flow.length - 1) * al.gap * k
    let give = 0
    for (const c of flow) {
      const m = c.layout?.margin
      used += (now.get(c.id) as Resolved).width + ((m?.l ?? 0) + (m?.r ?? 0)) * k
      if (c.type === 'text' && (c.layout?.width ?? 'fixed') === 'fixed') {
        const size = c.fontSize > 22 ? Math.max(c.fontSize * k, 22) : c.fontSize
        give += Math.max(0, c.width - minContent(c, size))
      }
    }
    return used - (box.width - (pad.l + pad.r) * k) - give
  }
  const walk = (els: CanvasElement[], parent: CanvasElement | undefined, flowParent: boolean) => {
    for (const el of els) {
      const box = now.get(el.id)
      const flat = design.get(el.id)
      if (!box || box.hidden || box.scale !== 1 || box.menu) continue
      const b = drawn(box, el.rotation)
      const d = flat && drawn(flat, el.rotation)
      const inFlow = flowParent && !el.layout?.absolute && el.layout?.pin !== 'stay'
      const pb = parent ? now.get(parent.id) : undefined
      const pd = parent ? design.get(parent.id) : undefined
      const shown = d && !d.hidden
      const view = outside(b, 0, width) - (shown ? outside(d, 0, designWidth) : 0)
      const row =
        inFlow && pb && pd && !pd.hidden
          ? outside(b, pb.x, pb.x + pb.width) - (shown ? outside(d, pd.x, pd.x + pd.width) : 0)
          : 0
      if (view > TOL || row > TOL) {
        const past = view >= row ? 'viewport' : 'row'
        out.push({
          page: page.id,
          id: el.id,
          type: el.type,
          width,
          past,
          ...(past === 'row' && parent ? { parent: parent.id } : {}),
          by: Math.round(Math.max(view, row)),
        })
        continue
      }
      if (el.type !== 'group' || el.scaleContent || el.autoLayout?.swipe) continue
      // a row its texts make fit in the export: what the engine pushes out of it is not out
      if (el.autoLayout?.direction === 'row' && rowExcess(el) <= TOL) {
        const own = el.children.filter((c) => {
          const cb = now.get(c.id)
          return cb && !cb.hidden && !c.layout?.absolute && c.layout?.pin !== 'stay'
        })
        if (
          own.some((c) => c.type === 'text') &&
          own.some((c) => outside(now.get(c.id) as Resolved, b.x, b.x + b.width) > TOL)
        )
          continue
      }
      walk(el.children, el, !!el.autoLayout)
    }
  }
  walk(page.elements, undefined, true)
  return out
}

/** a website's overflows at every checked width */
export function rowOverflows(t: Template, widths = OVERFLOW_WIDTHS): RowOverflow[] {
  if (t.category !== 'website') return []
  const rtl = isRtlDocument(t as never)
  return widths
    .filter((w) => w < t.width)
    .flatMap((w) => t.pages.flatMap((p) => pageOverflows(p, t.width, w, rtl, t.height)))
}

/** one line per element (its widest overflow), for the validator */
export function rowOverflowLines(t: Template): string[] {
  const worst = new Map<string, RowOverflow>()
  for (const o of rowOverflows(t)) {
    const key = `${o.page}/${o.id}`
    const was = worst.get(key)
    if (!was || o.width < was.width) worst.set(key, o)
  }
  return [...worst.values()].map(
    (o) =>
      `${t.id}.json: ${o.page}/${o.id} (${o.type}) runs ${o.by} px ${o.past === 'viewport' ? 'past the window' : `out of ${o.parent}`} at ${o.width} px (auto-layout.md, The desktop range)`,
  )
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const j = args.indexOf('--json')
  const json = j >= 0 ? args.splice(j, 2)[1] : undefined
  const files = args.length
    ? args.map((id) => `${id.replace(/\.json$/, '')}.json`)
    : readdirSync(TEMPLATES_DIR).filter((f) => f.startsWith('website-') && f.endsWith('.json'))
  const report: Record<string, RowOverflow[]> = {}
  const lines: string[] = []
  for (const f of files) {
    const t = JSON.parse(readFileSync(join(TEMPLATES_DIR, f), 'utf8')) as Template
    const found = rowOverflows(t)
    if (found.length) report[t.id] = found
    lines.push(...rowOverflowLines(t))
  }
  for (const line of lines) console.log(line)
  if (json) writeFileSync(json, JSON.stringify(report, null, 1))
  process.exit(lines.length ? 1 : 0)
}
