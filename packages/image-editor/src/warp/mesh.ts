// SPDX-License-Identifier: Apache-2.0
// Mesh warp (docs/spec/image-editor.md, Full image editor › Warps): a Move tool mode with
// a grid of n × n patches ((n + 1)² points) over the selection's box or the layer. Dragging a
// point bends the picture: the points' displacements are interpolated by bicubic
// (Catmull-Rom) patches, so the picture goes exactly with each point and stays where the
// points stay; the warped picture is drawn through a fine triangle mesh, sampled bilinearly.
// Enter applies (one undo step), Escape cancels.
import type { TileEdit } from '../history'
import { Adjustments, type Pending } from '../pending'
import { sample, type Pixels } from '../pixels'
import { bounds } from '../selection'
import type { ToolFactory, ToolHandler } from '../tools/context'
import type { Box, Point } from '../transform'
import MeshOptions from './MeshOptions.svelte'

export const GRIDS = [2, 3, 4, 6] as const

export interface MeshHandler extends ToolHandler {
  /** patches a side */
  readonly grid: number
  /** a new grid (the points start again) */
  setGrid(n: number): void
  /** the points, row by row */
  readonly points: readonly Point[]
}

/** the points of an n × n grid over `box`, row by row */
function gridPoints([x0, y0, x1, y1]: Box, n: number): Point[] {
  const out: Point[] = []
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) out.push([x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * j) / n])
  return out
}

/** Catmull-Rom weights of the four knots round t (0–1) */
function weights(t: number, w: Float64Array) {
  const t2 = t * t
  const t3 = t2 * t
  w[0] = 0.5 * (-t + 2 * t2 - t3)
  w[1] = 0.5 * (2 - 5 * t2 + 3 * t3)
  w[2] = 0.5 * (t + 4 * t2 - 3 * t3)
  w[3] = 0.5 * (t3 - t2)
}

/**
 * The fine mesh: (s + 1)² vertices, `k` a patch side, where the regular grid over `box` goes
 * when the points `home` move to `points` (x and y of each vertex, row by row).
 */
function fineMesh(box: Box, n: number, home: readonly Point[], points: readonly Point[]) {
  const [x0, y0, x1, y1] = box
  const k = Math.max(4, Math.min(32, Math.ceil(Math.max(x1 - x0, y1 - y0) / n / 8)))
  const s = n * k
  const xs = new Float64Array((s + 1) ** 2)
  const ys = new Float64Array((s + 1) ** 2)
  const wu = new Float64Array(4)
  const wv = new Float64Array(4)
  const knot = (i: number) => Math.min(n, Math.max(0, i))
  for (let j = 0; j <= s; j++) {
    const pj = Math.min(n - 1, Math.floor(j / k))
    weights(j / k - pj, wv)
    for (let i = 0; i <= s; i++) {
      const pi = Math.min(n - 1, Math.floor(i / k))
      weights(i / k - pi, wu)
      let dx = 0
      let dy = 0
      for (let b = 0; b < 4; b++)
        for (let a = 0; a < 4; a++) {
          const q = knot(pj - 1 + b) * (n + 1) + knot(pi - 1 + a)
          const w = wu[a]! * wv[b]!
          dx += w * (points[q]![0] - home[q]![0])
          dy += w * (points[q]![1] - home[q]![1])
        }
      const v = j * (s + 1) + i
      xs[v] = x0 + ((x1 - x0) * i) / s + dx
      ys[v] = y0 + ((y1 - y0) * j) / s + dy
    }
  }
  return { s, k, xs, ys }
}

/** what a warp starts from: the layer without the lifted pixels, and the lifted pixels (and mask) */
interface Lifted {
  box: Box
  base: Uint8ClampedArray
  rest: Uint8ClampedArray
  lifted: Pixels
  mask: Pixels | null
}

function lift(p: Pixels, mask: Uint8Array | null, box: Box): Lifted {
  const { width, data } = p
  const [bx0, by0, bx1, by1] = box
  const bw = bx1 - bx0
  const bh = by1 - by0
  const rest = new Uint8ClampedArray(data)
  const lifted: Pixels = { width: bw, height: bh, data: new Uint8ClampedArray(bw * bh * 4) }
  const liftedMask: Pixels | null = mask
    ? { width: bw, height: bh, data: new Uint8ClampedArray(bw * bh * 4) }
    : null
  for (let y = 0; y < bh; y++)
    for (let x = 0; x < bw; x++) {
      const q = (y + by0) * width + x + bx0
      const m = mask ? mask[q]! : 255
      const i = (y * bw + x) * 4
      lifted.data.set(data.subarray(q * 4, q * 4 + 3), i)
      lifted.data[i + 3] = (data[q * 4 + 3]! * m) / 255
      rest[q * 4 + 3] = (data[q * 4 + 3]! * (255 - m)) / 255
      if (liftedMask) liftedMask.data.set([255, 255, 255, m], i)
    }
  return { box, base: new Uint8ClampedArray(data), rest, lifted, mask: liftedMask }
}

/**
 * Draws the lifted pixels through the mesh onto the layer (as it was without them); returns
 * the moved mask when there is a selection.
 */
function render(
  p: Pixels,
  from: Lifted,
  mesh: ReturnType<typeof fineMesh>,
  scratch: Uint8ClampedArray,
): Uint8Array | null {
  const { width, height, data } = p
  const { lifted, mask } = from
  const [bx0, by0, bx1, by1] = from.box
  const bw = bx1 - bx0
  const bh = by1 - by0
  const { s, xs, ys } = mesh
  data.set(from.rest)
  scratch.fill(0)
  const moved = mask ? new Uint8Array(width * height) : null
  // the box's own coordinates of a fine vertex (pixel centres at whole numbers)
  const su = (i: number) => (bw * i) / s - 0.5
  const sv = (j: number) => (bh * j) / s - 0.5
  let dx0 = width
  let dy0 = height
  let dx1 = 0
  let dy1 = 0
  const triangle = (
    a: number,
    b: number,
    c: number,
    ua: number,
    va: number,
    ub: number,
    vb: number,
    uc: number,
    vc: number,
  ) => {
    const ax = xs[a]!,
      ay = ys[a]!,
      bx = xs[b]!,
      by = ys[b]!,
      cx = xs[c]!,
      cy = ys[c]!
    const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
    if (Math.abs(det) < 1e-9) return
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx)))
    const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy)))
    const x1 = Math.min(width, Math.ceil(Math.max(ax, bx, cx)) + 1)
    const y1 = Math.min(height, Math.ceil(Math.max(ay, by, cy)) + 1)
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const px = x + 0.5
        const py = y + 0.5
        const l1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / det
        const l2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / det
        const l3 = 1 - l1 - l2
        if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue
        const u = Math.min(bw - 1, Math.max(0, l1 * ua + l2 * ub + l3 * uc))
        const v = Math.min(bh - 1, Math.max(0, l1 * va + l2 * vb + l3 * vc))
        const q = y * width + x
        // sample() reuses its result: the mask first
        if (moved) moved[q] = sample(mask!, u, v)[3]!
        const c = sample(lifted, u, v)
        scratch.set(c, q * 4)
        dx0 = Math.min(dx0, x)
        dy0 = Math.min(dy0, y)
        dx1 = Math.max(dx1, x + 1)
        dy1 = Math.max(dy1, y + 1)
      }
  }
  for (let j = 0; j < s; j++)
    for (let i = 0; i < s; i++) {
      const a = j * (s + 1) + i
      const b = a + 1
      const c = a + s + 2
      const d = a + s + 1
      triangle(a, b, c, su(i), sv(j), su(i + 1), sv(j), su(i + 1), sv(j + 1))
      triangle(a, c, d, su(i), sv(j), su(i + 1), sv(j + 1), su(i), sv(j + 1))
    }
  // the warped pixels over what the layer keeps
  for (let y = dy0; y < dy1; y++)
    for (let x = dx0; x < dx1; x++) {
      const i = (y * width + x) * 4
      const sa = scratch[i + 3]! / 255
      if (sa <= 0) continue
      const da = data[i + 3]! / 255
      const oa = sa + da * (1 - sa)
      for (let c = 0; c < 3; c++)
        data[i + c] = (scratch[i + c]! * sa + data[i + c]! * da * (1 - sa)) / oa
      data[i + 3] = oa * 255
    }
  return moved
}

export const meshWarp: ToolFactory = (ctx) => {
  const { doc } = ctx
  let grid = 3
  let home: Point[] = []
  let points: Point[] = []
  let session: {
    pixels: Pixels
    from: Lifted
    edit: TileEdit
    scratch: Uint8ClampedArray
    selection: Uint8Array | null
  } | null = null
  let mesh: ReturnType<typeof fineMesh> | null = null
  let moved: Uint8Array | null = null
  let grab: { k: number; from: Point; start: Point } | null = null
  let hover = -1
  let pending = 0
  /** the points after each drag (Ctrl/⌘+Z steps back through them) */
  let steps = new Adjustments<Point[]>([])
  const copy = (list: Point[]) => list.map((pt) => [...pt] as Point)

  function redraw() {
    pending = 0
    if (!session) return
    mesh = fineMesh(session.from.box, grid, home, points)
    moved = render(session.pixels, session.from, mesh, session.scratch)
    ctx.recomposite()
    ctx.draw()
  }
  /** at the next frame (at once without one) */
  function schedule() {
    if (pending) return
    if (typeof requestAnimationFrame !== 'function') return redraw()
    pending = requestAnimationFrame(() => {
      void ctx.enqueue(redraw, { finish: false, press: false })
    })
  }
  function end() {
    if (pending && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(pending)
    pending = 0
    session = null
    mesh = null
    grab = null
    ctx.draw()
  }
  const changed = () => points.some((pt, i) => pt[0] !== home[i]![0] || pt[1] !== home[i]![1])
  /** the point within 10 screen pixels of (x, y), or -1 */
  const near = (x: number, y: number) => {
    let best = -1
    let dist = 10
    points.forEach(([px, py], i) => {
      const d = Math.hypot(px - x, py - y) * ctx.view.zoom
      if (d < dist) [best, dist] = [i, d]
    })
    return best
  }

  const handler: MeshHandler = {
    get grid() {
      return grid
    },
    get points() {
      return points
    },
    setGrid(n) {
      grid = n
      if (!session) return
      home = gridPoints(session.from.box, n)
      points = home.map((pt) => [...pt] as Point)
      steps = new Adjustments(copy(points))
      redraw()
    },
    options: MeshOptions,
    cursor: () => (grab || hover >= 0 ? 'move' : 'default'),
    activate() {
      if (doc.layer.kind) {
        ctx.notice(ctx.t('noPixels'))
        return ctx.exitMode?.()
      }
      if (doc.lockedLayer()) return ctx.exitMode?.()
      const box = doc.selection
        ? bounds(doc.selection, doc.width, doc.height)
        : ([0, 0, doc.width, doc.height] as Box)
      if (!box) return ctx.exitMode?.()
      const edit = doc.begin('meshWarp')
      if (!edit) return
      edit.touchAll()
      const p = doc.layer.pixels
      session = {
        pixels: p,
        from: lift(p, doc.selection, box),
        edit,
        scratch: new Uint8ClampedArray(p.data.length),
        selection: doc.selection,
      }
      home = gridPoints(box, grid)
      points = home.map((pt) => [...pt] as Point)
      steps = new Adjustments(copy(points))
      mesh = fineMesh(box, grid, home, points)
      ctx.draw()
    },
    pending(): Pending | null {
      if (!session) return null
      const show = () => {
        grab = null
        points = copy(steps.current)
        redraw()
      }
      return {
        undo() {
          if (steps.undo()) return show()
          handler.cancel!()
          ctx.exitMode?.()
        },
        redo() {
          if (steps.redo()) show()
        },
        canRedo: steps.canRedo,
      }
    },
    down(p) {
      if (!session) return
      const k = near(p.x, p.y)
      if (k >= 0) grab = { k, from: [p.x, p.y], start: [...points[k]!] as Point }
    },
    move(p) {
      if (!grab) {
        hover = session ? near(p.x, p.y) : -1
        return
      }
      points[grab.k] = [grab.start[0] + p.x - grab.from[0], grab.start[1] + p.y - grab.from[1]]
      schedule()
    },
    up() {
      if (!grab) return
      const { k, start } = grab
      grab = null
      if (points[k]![0] !== start[0] || points[k]![1] !== start[1]) steps.push(copy(points))
      redraw()
    },
    commit() {
      if (!session) return false
      const { edit, selection } = session
      if (changed()) {
        redraw()
        if (selection && moved) ctx.setSelection(moved)
        doc.commit(edit)
      } else session.pixels.data.set(session.from.base)
      end()
      return true
    },
    cancel() {
      if (!session) return false
      session.pixels.data.set(session.from.base)
      end()
      ctx.recomposite()
      return true
    },
    deactivate() {
      handler.cancel!()
    },
    overlay(c) {
      if (!mesh) return
      const { s, k, xs, ys } = mesh
      const { x: ox, y: oy, zoom } = ctx.view
      const at = (v: number): [number, number] => [ox + xs[v]! * zoom, oy + ys[v]! * zoom]
      c.beginPath()
      // the grid's lines through the points, curved as the patches are
      for (let line = 0; line <= grid; line++)
        for (const across of [false, true])
          for (let t = 0; t <= s; t++) {
            const v = across ? t * (s + 1) + line * k : line * k * (s + 1) + t
            if (t) c.lineTo(...at(v))
            else c.moveTo(...at(v))
          }
      c.strokeStyle = '#1c7ed6'
      c.lineWidth = 1
      c.stroke()
      c.fillStyle = '#fff'
      for (let j = 0; j <= grid; j++)
        for (let i = 0; i <= grid; i++) {
          const [x, y] = at(j * k * (s + 1) + i * k)
          c.fillRect(x - 4, y - 4, 8, 8)
          c.strokeRect(x - 4, y - 4, 8, 8)
        }
    },
  }
  return handler
}
