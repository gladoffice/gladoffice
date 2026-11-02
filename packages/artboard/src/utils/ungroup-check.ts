// SPDX-License-Identifier: Apache-2.0
// What Ungroup checks before it keeps a change (docs/spec/editors.md, Group and ungroup): every
// element of a page as the canvas draws it — its four corners on the page, its opacity, its
// font size and its place in the paint order — at the design width and, for websites and apps,
// at the preview widths. Ungroup, its tests and the template sweeps compare these before and
// after an edit.
import type { ArtboardDocument, CanvasElement, Page } from '../types'
import { resolveKind } from '../export/html/kind'
import { resolveLayout } from '../layout/resolve'
import { resolvedPage } from '../layout/render'
import { relayoutChanged } from '../components/responsive/ops'
import { storedMeasure } from '../components/responsive/measure'
import { BREAKPOINTS } from '../layout/breakpoints'
import { isRtlDocument } from '../layout/direction'

type Pt = [number, number]
/** a 2-D affine map: [a, b, c, d, e, f] maps (x, y) to (a x + c y + e, b x + d y + f) */
type M = [number, number, number, number, number, number]

const ID: M = [1, 0, 0, 1, 0, 0]
const mul = (p: M, q: M): M => [
  p[0] * q[0] + p[2] * q[1],
  p[1] * q[0] + p[3] * q[1],
  p[0] * q[2] + p[2] * q[3],
  p[1] * q[2] + p[3] * q[3],
  p[0] * q[4] + p[2] * q[5] + p[4],
  p[1] * q[4] + p[3] * q[5] + p[5],
]
const apply = (m: M, x: number, y: number): Pt => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]

/** an element's own map: placed at (x, y), turned about its centre */
function own(el: CanvasElement): M {
  const t: M = [1, 0, 0, 1, el.x, el.y]
  if (!el.rotation) return t
  const r = (el.rotation * Math.PI) / 180
  const [cx, cy] = [el.width / 2, el.height / 2]
  const rot: M = [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]
  return mul(mul(mul(t, [1, 0, 0, 1, cx, cy]), rot), [1, 0, 0, 1, -cx, -cy])
}

interface Drawn {
  hidden: boolean
  corners: Pt[]
  opacity: number
  /** a text's drawn size */
  fontSize?: number
  /** paint order among the page's drawn elements */
  z: number
}

/** every non-group element of a page as drawn (groups draw nothing of their own) */
function drawnLeaves(page: Page): Map<string, Drawn> {
  const out = new Map<string, Drawn>()
  let z = 0
  const walk = (els: CanvasElement[], m: M, opacity: number, scale: number, hidden: boolean) => {
    for (const el of els) {
      const h = hidden || !!el.hidden
      const mm = mul(m, own(el))
      const o = opacity * el.opacity
      if (el.type === 'group') {
        const k = el.drawScale ?? 1
        walk(el.children, k === 1 ? mm : mul(mm, [k, 0, 0, k, 0, 0]), o, scale * k, h)
        continue
      }
      const corners: Pt[] = [apply(mm, 0, 0), apply(mm, el.width, 0), apply(mm, el.width, el.height), apply(mm, 0, el.height)]
      out.set(el.id, {
        hidden: h,
        corners,
        opacity: o,
        ...(el.type === 'text' ? { fontSize: el.fontSize * scale } : {}),
        z: z++,
      })
    }
  }
  walk(page.elements, ID, 1, 1, false)
  return out
}

/**
 * The widths where a document must draw exactly as before: its own, and for websites and
 * apps each breakpoint's preview (tablet and phone; an app's tablet), where an edit can
 * write an override.
 */
export function checkWidths(doc: ArtboardDocument): number[] {
  const kind = resolveKind(doc)
  if (kind === 'site') return [doc.width, BREAKPOINTS.tablet.preview, BREAKPOINTS.phone.preview]
  if (kind === 'app') return [doc.width, 768]
  return [doc.width]
}

/**
 * The other preview widths (components/responsive/preview.svelte.ts): a website's Laptop
 * (its desktop range, no override of its own) and an app's small and large phones. Placed
 * elements follow their constraints there, so they are measured, not required to match.
 */
export function baseWidths(doc: ArtboardDocument): number[] {
  const kind = resolveKind(doc)
  if (kind === 'site') return [1024]
  if (kind === 'app') return [360, 430]
  return []
}

/** the page as the canvas draws it at `width` (the stored geometry at the design width) */
export function drawnAt(doc: ArtboardDocument, page: Page, width: number): Map<string, Drawn> {
  if (width === doc.width) return drawnLeaves(page)
  const kind = resolveKind(doc) === 'app' ? 'app' : 'site'
  const { boxes } = resolveLayout(page, width, storedMeasure, {
    designWidth: doc.width,
    designHeight: doc.height,
    kind,
    rtl: isRtlDocument(doc),
  })
  return drawnLeaves(resolvedPage(page, boxes, width, doc.width, kind))
}

/**
 * The page as the editor holds it after edits: relaid at the document's width until the
 * layout gives it back unchanged (a relayout can move a box a second time when the first
 * changed the design box an absolute child is measured from)
 */
export function relaid(doc: ArtboardDocument, page: Page): Page {
  const kind = resolveKind(doc)
  let out = page
  for (let i = 0; i < 4; i++) {
    const next = relayoutChanged(out, doc.width, storedMeasure, {
      kind: kind === 'app' ? 'app' : 'site',
      designHeight: doc.height,
      rtl: isRtlDocument(doc),
    })
    if (next === out) break
    out = next
  }
  return out
}

export interface Difference {
  id: string
  width: number
  kind: 'missing' | 'hidden' | 'moved' | 'opacity' | 'font' | 'order'
  /** the largest corner distance, px */
  by?: number
}

/**
 * What changed between two drawings of a page: elements missing, shown or hidden, moved
 * (any corner more than `tol` px), faded, resized type, or painted in another order.
 */
export function compareDrawn(a: Map<string, Drawn>, b: Map<string, Drawn>, width: number, tol = 0.5): Difference[] {
  const out: Difference[] = []
  const order: string[] = []
  for (const [id, x] of a) {
    const y = b.get(id)
    if (!y) {
      out.push({ id, width, kind: 'missing' })
      continue
    }
    if (x.hidden !== y.hidden) {
      out.push({ id, width, kind: 'hidden' })
      continue
    }
    if (x.hidden) continue
    order.push(id)
    const by = Math.max(...x.corners.map((p, i) => Math.hypot(p[0] - y.corners[i]![0], p[1] - y.corners[i]![1])))
    if (by > tol) out.push({ id, width, kind: 'moved', by: Math.round(by * 10) / 10 })
    else if (Math.abs(x.opacity - y.opacity) > 0.01) out.push({ id, width, kind: 'opacity' })
    else if (x.fontSize !== undefined && Math.abs(x.fontSize - (y.fontSize ?? 0)) > 0.05)
      out.push({ id, width, kind: 'font' })
  }
  const zs = order.map((id) => b.get(id)!.z)
  for (let i = 1; i < zs.length; i++)
    if (zs[i]! < zs[i - 1]!) {
      out.push({ id: order[i]!, width, kind: 'order' })
      break
    }
  return out
}
