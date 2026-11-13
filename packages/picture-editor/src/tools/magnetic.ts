// SPDX-License-Identifier: Apache-2.0
// Magnetic lasso (docs/spec/picture-editor.md, Selection tools), loaded when first chosen: a
// click starts; the outline follows the strongest edge between the last anchor and the
// pointer, the cheapest path over the flattened picture's gradient (Dijkstra, 8 neighbours),
// ending on the strongest edge within Width px of the pointer. Anchors drop by themselves
// (Frequency) and at a click; Backspace removes the last one; a double-click, Enter or a
// click on the first anchor closes; Escape drops it.
import type { Pending } from '../pending'
import { lassoMask, type SelectMode } from '../selection'
import type { Point } from '../transform'
import type { ToolFactory, ToolHandler, ToolPointer } from './context'
import { MagneticOptions } from './select/magnetic-options.svelte'
import Options from './select/MagneticOptions.svelte'
import { markAnchors, modeOf, near, strokeOutline } from './select/outline'

export interface MagneticHandler extends ToolHandler {
  state: MagneticOptions
  /** the outline so far, anchors and the live part to the pointer, in picture pixels */
  outline(): Point[]
}

/** the gradient's strength a pixel, 0–255 (Sobel on the luminance; a black-white step is 255) */
function edges(p: { width: number; height: number; data: Uint8ClampedArray }): Uint8Array {
  const { width: w, height: h, data } = p
  const lum = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++)
    lum[i] = ((data[i * 4]! * 0.299 + data[i * 4 + 1]! * 0.587 + data[i * 4 + 2]! * 0.114) * data[i * 4 + 3]!) / 255
  const out = new Uint8Array(w * h)
  const L = (x: number, y: number) => lum[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))]!
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const gx = L(x + 1, y - 1) + 2 * L(x + 1, y) + L(x + 1, y + 1) - L(x - 1, y - 1) - 2 * L(x - 1, y) - L(x - 1, y + 1)
      const gy = L(x - 1, y + 1) + 2 * L(x, y + 1) + L(x + 1, y + 1) - L(x - 1, y - 1) - 2 * L(x, y - 1) - L(x + 1, y - 1)
      out[y * w + x] = Math.min(255, Math.hypot(gx, gy) / 4)
    }
  return out
}

/** the largest box a path search covers (px); beyond it the outline closes with a straight line */
const MAX_SEARCH = 4_000_000

export const magnetic: ToolFactory = (ctx) => {
  const state = new MagneticOptions()
  let edge: Uint8Array = new Uint8Array(0)
  let w = 0
  let h = 0
  let run: {
    mode: SelectMode
    /** pixel index of each anchor, and the length of `fixed` when it dropped */
    anchors: { at: number; end: number }[]
    /** the outline up to the last anchor, as pixel indices */
    fixed: number[]
    /** the live part from the last anchor to the pointer's edge */
    live: number[]
  } | null = null
  /** the anchors removed, last first, with the outline up to each: Ctrl/⌘+Shift+Z puts them back */
  let removed: { anchor: { at: number; end: number }; part: number[] }[] = []
  /** removes the last anchor, and with it the outline when none is left */
  function back() {
    const r = run
    if (!r) return
    const anchor = r.anchors.pop()!
    const end = r.anchors.at(-1)?.end ?? 0
    removed.push({ anchor, part: r.fixed.slice(end) })
    if (!r.anchors.length) run = null
    else {
      r.fixed.length = end
      r.live = []
    }
    ctx.draw()
  }

  const index = (x: number, y: number) =>
    Math.min(h - 1, Math.max(0, Math.floor(y))) * w + Math.min(w - 1, Math.max(0, Math.floor(x)))
  const point = (i: number): Point => [(i % w) + 0.5, Math.floor(i / w) + 0.5]

  /** the cheapest path from pixel `a` to pixel `b` (without `a`), searched in their box widened by `pad` */
  function wire(a: number, b: number, pad: number): number[] {
    const ax = a % w
    const ay = Math.floor(a / w)
    const bx = b % w
    const by = Math.floor(b / w)
    const x0 = Math.max(0, Math.min(ax, bx) - pad)
    const y0 = Math.max(0, Math.min(ay, by) - pad)
    const bw = Math.min(w, Math.max(ax, bx) + pad + 1) - x0
    const bh = Math.min(h, Math.max(ay, by) + pad + 1) - y0
    if (a === b) return []
    if (bw * bh > MAX_SEARCH) return [b]
    const floor = state.contrast * 2.55
    const cost = (i: number) => (edge[i]! < floor ? 1 : 1.02 - edge[i]! / 255)
    const dist = new Float64Array(bw * bh).fill(Infinity)
    const prev = new Int32Array(bw * bh).fill(-1)
    const local = (i: number) => (Math.floor(i / w) - y0) * bw + (i % w) - x0
    // a binary heap of [distance, local index]
    const heap: number[] = []
    const push = (d: number, i: number) => {
      let k = heap.length / 2
      heap.push(d, i)
      while (k > 0) {
        const up = (k - 1) >> 1
        if (heap[up * 2]! <= d) break
        heap[k * 2] = heap[up * 2]!
        heap[k * 2 + 1] = heap[up * 2 + 1]!
        k = up
      }
      heap[k * 2] = d
      heap[k * 2 + 1] = i
    }
    const pop = (): [number, number] => {
      const top: [number, number] = [heap[0]!, heap[1]!]
      const i = heap.pop()!
      const d = heap.pop()!
      const n = heap.length / 2
      if (n) {
        let k = 0
        for (;;) {
          let c = k * 2 + 1
          if (c >= n) break
          if (c + 1 < n && heap[(c + 1) * 2]! < heap[c * 2]!) c++
          if (heap[c * 2]! >= d) break
          heap[k * 2] = heap[c * 2]!
          heap[k * 2 + 1] = heap[c * 2 + 1]!
          k = c
        }
        heap[k * 2] = d
        heap[k * 2 + 1] = i
      }
      return top
    }
    const start = local(a)
    const goal = local(b)
    dist[start] = 0
    push(0, start)
    while (heap.length) {
      const [d, i] = pop()
      if (i === goal) break
      if (d > dist[i]!) continue
      const x = i % bw
      const y = Math.floor(i / bw)
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= bw || ny >= bh) continue
          const n = ny * bw + nx
          const nd = d + cost((ny + y0) * w + nx + x0) * (dx && dy ? Math.SQRT2 : 1)
          if (nd < dist[n]!) {
            dist[n] = nd
            prev[n] = i
            push(nd, n)
          }
        }
    }
    const path: number[] = []
    for (let i = goal; i !== start && i >= 0; i = prev[i]!) path.push((Math.floor(i / bw) + y0) * w + (i % bw) + x0)
    return path.reverse()
  }

  /** the strongest edge within Width px of the pointer (the nearest of equals), else the pointer's pixel */
  function target(p: ToolPointer): number {
    const r = state.width
    const cx = Math.floor(p.x)
    const cy = Math.floor(p.y)
    const floor = state.contrast * 2.55
    let best = index(p.x, p.y)
    let strength = -1
    let distance = Infinity
    for (let y = Math.max(0, cy - r); y <= Math.min(h - 1, cy + r); y++)
      for (let x = Math.max(0, cx - r); x <= Math.min(w - 1, cx + r); x++) {
        const d = Math.hypot(x - cx, y - cy)
        const e = edge[y * w + x]!
        if (d > r || e < floor || e < strength || (e === strength && d >= distance)) continue
        best = y * w + x
        strength = e
        distance = d
      }
    return best
  }

  const last = () => run!.anchors.at(-1)!.at
  /** the live part to the pointer, fixing anchors along it every so often (Frequency) */
  function follow(p: ToolPointer) {
    if (!run) return
    run.live = wire(last(), target(p), state.width)
    const spacing = state.frequency ? Math.round(5 + (100 - state.frequency) * 0.8) : Infinity
    while (run.live.length > spacing) anchor(spacing)
  }
  /** the live part up to `n` points becomes fixed, ending in an anchor */
  function anchor(n = run!.live.length) {
    const r = run!
    const part = r.live.splice(0, n)
    if (!part.length) return
    r.fixed.push(...part)
    r.anchors.push({ at: part.at(-1)!, end: r.fixed.length })
    removed = []
  }
  /** the outline into the selection, closed along the edge back to the first anchor */
  function close(): boolean {
    if (!run) return false
    const r = run
    run = null
    const path = [...r.fixed, ...r.live]
    path.push(...wire(path.at(-1)!, r.anchors[0]!.at, state.width))
    if (path.length >= 3) ctx.select(lassoMask(ctx.doc.width, ctx.doc.height, path.map(point)), r.mode)
    ctx.draw()
    return true
  }

  const handler: MagneticHandler = {
    state,
    options: Options,
    cursor: 'crosshair',
    outline: () => (run ? [...run.fixed, ...run.live].map(point) : []),
    down(p) {
      if (!run) {
        w = ctx.doc.width
        h = ctx.doc.height
        edge = edges(ctx.snapshot())
        const at = index(p.x, p.y)
        run = { mode: modeOf(p), anchors: [{ at, end: 1 }], fixed: [at], live: [] }
        return ctx.draw()
      }
      if (p.clicks >= 2) return void close()
      if (run.anchors.length > 1 && near(ctx.view, point(run.anchors[0]!.at), [p.x, p.y])) {
        run.live = wire(last(), run.anchors[0]!.at, state.width)
        return void close()
      }
      follow(p)
      anchor()
      ctx.draw()
    },
    move(p) {
      if (!run) return
      follow(p)
      ctx.draw()
    },
    up() {},
    key(e) {
      if (!run || e.key !== 'Backspace') return false
      back()
      return true
    },
    pending(): Pending | null {
      const r = run
      if (!r) return null
      return {
        undo: back,
        redo() {
          const last = removed.pop()
          if (!last) return
          r.fixed.push(...last.part)
          r.anchors.push(last.anchor)
          r.live = []
          ctx.draw()
        },
        canRedo: removed.length > 0,
      }
    },
    commit: close,
    cancel() {
      const had = Boolean(run)
      run = null
      return had
    },
    overlay(c) {
      if (!run) return
      strokeOutline(c, ctx.view, handler.outline())
      markAnchors(c, ctx.view, run.anchors.map((a) => point(a.at)))
    },
  }
  return handler
}
