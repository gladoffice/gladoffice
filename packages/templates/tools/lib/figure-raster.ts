// SPDX-License-Identifier: MIT
// A library figure as the renderers paint it, without a browser (docs/spec/svg-asset-library.md,
// 13, Figures as the library draws them): its shapes in paint order with their outlines in the
// figure's own units (offsets, turns and flips applied, motion at rest), and a small rasteriser
// that tells, per pixel, which shape shows there (fill rule and stroke width kept).
import { flatten } from '@gladoffice/artboard/utils/drawnPath'

export interface FigureNode {
  id?: unknown
  type?: unknown
  name?: unknown
  path?: unknown
  x?: unknown
  y?: unknown
  width?: unknown
  height?: unknown
  rotation?: unknown
  flipH?: unknown
  flipV?: unknown
  hidden?: unknown
  fill?: unknown
  stroke?: unknown
  strokeWidth?: unknown
  fillRule?: unknown
  opacity?: unknown
  pivot?: unknown
  assetId?: unknown
  assetRig?: {
    bones?: Record<string, { parent?: string | null; pivot?: number[]; end?: number[] }>
  }
  children?: FigureNode[]
  [k: string]: unknown
}

/** x' = a x + c y + e, y' = b x + d y + f */
export type Affine = [number, number, number, number, number, number]
type Poly = { x: number[]; y: number[]; closed: boolean }

export interface FigureLeaf {
  id: string
  /** the figure's child it sits in (its index), and the bone group it was drawn in */
  top: number
  bone?: string
  /** what shows: the same key, the same look */
  paint: string
  filled: boolean
  evenodd: boolean
  /** stroke half-width in the figure's units, 0 without a stroke */
  halfStroke: number
  /** each piece (subpath) as a polyline in the figure's units */
  pieces: Poly[]
}

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d)
export const mul = (p: Affine, q: Affine): Affine => [
  p[0] * q[0] + p[2] * q[1],
  p[1] * q[0] + p[3] * q[1],
  p[0] * q[2] + p[2] * q[3],
  p[1] * q[2] + p[3] * q[3],
  p[0] * q[4] + p[2] * q[5] + p[4],
  p[1] * q[4] + p[3] * q[5] + p[5],
]
export const IDENTITY: Affine = [1, 0, 0, 1, 0, 0]
export const apply = (m: Affine, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
]

/** an element's own transform: its offset, then its turn about its centre */
export function ownTransform(n: FigureNode): Affine {
  const w = num(n.width)
  const h = num(n.height)
  let m: Affine = [1, 0, 0, 1, num(n.x), num(n.y)]
  const r = (num(n.rotation) * Math.PI) / 180
  if (r) {
    const [c, s] = [Math.cos(r), Math.sin(r)]
    m = mul(m, [1, 0, 0, 1, w / 2, h / 2])
    m = mul(m, [c, s, -s, c, 0, 0])
    m = mul(m, [1, 0, 0, 1, -w / 2, -h / 2])
  }
  return m
}

const painted = (v: unknown) =>
  (typeof v === 'string' && v !== '' && v !== 'none' && v !== 'transparent') ||
  (!!v && typeof v === 'object')

/**
 * the figure's shapes in paint order, in its own units (its box from 0, 0); motion at rest,
 * or each child of the figure moved by `pose` (its motion at a moment, in the figure's units)
 */
export function figureLeaves(
  g: FigureNode,
  pose?: (child: FigureNode, index: number) => Affine | undefined,
): FigureLeaf[] {
  const out: FigureLeaf[] = []
  const walk = (node: FigureNode, m: Affine, top: number, bone?: string) => {
    for (const [i, c] of (node.children ?? []).entries()) {
      // hidden, or invisible at rest (a sprite's other frames, shown in turn by its motion)
      if (c.hidden || c.opacity === 0) continue
      const t = node === g ? i : top
      const moved = node === g && pose ? pose(c, i) : undefined
      const cm = mul(moved ? mul(m, moved) : m, ownTransform(c))
      if (c.type === 'group') {
        walk(c, cm, t, typeof c.name === 'string' ? c.name : bone)
        continue
      }
      if (c.type !== 'shape' || typeof c.path !== 'string') continue
      const w = num(c.width)
      const h = num(c.height)
      let pm = cm
      if (c.flipH || c.flipV)
        pm = mul(pm, [c.flipH ? -1 : 1, 0, 0, c.flipV ? -1 : 1, c.flipH ? w : 0, c.flipV ? h : 0])
      pm = mul(pm, [w / 100, 0, 0, h / 100, 0, 0])
      const filled = painted(c.fill)
      const sw = painted(c.stroke) ? num(c.strokeWidth) : 0
      if (!filled && sw <= 0) continue
      const scale = Math.sqrt(Math.abs(cm[0] * cm[3] - cm[1] * cm[2])) || 1
      const pieces = flatten(c.path).map((p) => {
        const x: number[] = []
        const y: number[] = []
        for (let k = 0; k < p.x.length; k++) {
          const [px, py] = apply(pm, p.x[k]!, p.y[k]!)
          x.push(px)
          y.push(py)
        }
        return { x, y, closed: p.closed }
      })
      out.push({
        id: String(c.id),
        top: t,
        bone,
        paint: JSON.stringify([
          filled ? c.fill : null,
          sw > 0 ? c.stroke : null,
          num(c.opacity, 1),
        ]),
        filled,
        evenodd: c.fillRule === 'evenodd',
        halfStroke: sw > 0 ? (sw * scale) / 2 : 0,
        pieces,
      })
    }
  }
  walk(g, IDENTITY, -1)
  return out
}

/** a piece's box: x0, y0, x1, y1 */
export type Box = [number, number, number, number]
export function polyBox(p: Poly): Box {
  return [Math.min(...p.x), Math.min(...p.y), Math.max(...p.x), Math.max(...p.y)]
}

/** one layer of a raster: the pieces to fill together (one fill rule), with a stroke */
export interface Layer {
  /** what is written into the pixels it covers */
  label: number
  pieces: Poly[]
  filled: boolean
  evenodd: boolean
  halfStroke: number
}

/**
 * the layers painted in order into a width × height grid, `k` pixels per unit from (x0, y0):
 * each pixel holds the label of the last layer that covers its centre, -1 where none does
 */
export function raster(
  layers: Layer[],
  width: number,
  height: number,
  k: number,
  x0 = 0,
  y0 = 0,
): Int32Array {
  const px = new Int32Array(width * height).fill(-1)
  const sx = (v: number) => (v - x0) * k
  const sy = (v: number) => (v - y0) * k
  for (const L of layers) {
    if (L.filled) {
      // scanline at each row's centre; nonzero or even-odd over all pieces
      const edges: [number, number, number, number, number][] = []
      for (const p of L.pieces) {
        const n = p.x.length
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n
          const [ax, ay, bx, by] = [sx(p.x[i]!), sy(p.y[i]!), sx(p.x[j]!), sy(p.y[j]!)]
          if (ay !== by) edges.push(ay < by ? [ax, ay, bx, by, 1] : [bx, by, ax, ay, -1])
        }
      }
      // active edges: sorted by their top, dropped once a row passes their bottom
      edges.sort((a, b) => a[1] - b[1])
      let next = 0
      let active: typeof edges = []
      const top = edges.length ? Math.max(0, Math.floor(edges[0]![1])) : height
      for (let row = top; row < height; row++) {
        const cy = row + 0.5
        while (next < edges.length && edges[next]![1] <= cy) active.push(edges[next++]!)
        active = active.filter((e) => e[3] > cy)
        if (!active.length && next >= edges.length) break
        const xs: [number, number][] = []
        for (const [ax, ay, bx, by, d] of active)
          if (cy >= ay) xs.push([ax + ((cy - ay) / (by - ay)) * (bx - ax), d])
        if (!xs.length) continue
        xs.sort((a, b) => a[0] - b[0])
        let wind = 0
        for (let i = 0; i < xs.length - 1; i++) {
          wind += xs[i]![1]
          const inside = L.evenodd ? (i + 1) % 2 === 1 : wind !== 0
          if (!inside) continue
          const from = Math.max(0, Math.ceil(xs[i]![0] - 0.5))
          const to = Math.min(width - 1, Math.ceil(xs[i + 1]![0] - 0.5) - 1)
          for (let c = from; c <= to; c++) px[row * width + c] = L.label
        }
      }
    }
    if (L.halfStroke > 0) {
      const hw = Math.max(0.5, L.halfStroke * k)
      for (const p of L.pieces) {
        const n = p.x.length
        const segs = p.closed ? n : n - 1
        for (let i = 0; i < segs; i++) {
          const j = (i + 1) % n
          const [ax, ay, bx, by] = [sx(p.x[i]!), sy(p.y[i]!), sx(p.x[j]!), sy(p.y[j]!)]
          const c0 = Math.max(0, Math.floor(Math.min(ax, bx) - hw))
          const c1 = Math.min(width - 1, Math.ceil(Math.max(ax, bx) + hw))
          const r0 = Math.max(0, Math.floor(Math.min(ay, by) - hw))
          const r1 = Math.min(height - 1, Math.ceil(Math.max(ay, by) + hw))
          const dx = bx - ax
          const dy = by - ay
          const len2 = dx * dx + dy * dy || 1
          for (let r = r0; r <= r1; r++)
            for (let c = c0; c <= c1; c++) {
              const qx = c + 0.5 - ax
              const qy = r + 0.5 - ay
              const t = Math.max(0, Math.min(1, (qx * dx + qy * dy) / len2))
              if ((qx - t * dx) ** 2 + (qy - t * dy) ** 2 <= hw * hw) px[r * width + c] = L.label
            }
        }
      }
    }
  }
  return px
}
