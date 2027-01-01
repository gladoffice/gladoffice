// SPDX-License-Identifier: Apache-2.0
// Our own layout engine for the ten SmartArt layouts (docs/spec/smartart.md, Layouts), and the
// one place that says which engine draws a mind map or a flowchart (docs/spec/diagrams.md).
import { flowchart } from './flowchart'
import { fitGraph, flipped, type Graph } from './graph'
import { mindMap } from './mind-map'
import {
  childIndexes,
  isRightToLeft,
  shownNodes,
  subtreeEnd,
  type Diagram,
  type DiagramNode,
  type OfficeLayout,
} from './model'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export type NodeGeometry =
  'rect' | 'rounded-rect' | 'ellipse' | 'chevron' | 'pentagon-arrow' | 'polygon'

export interface DiagramShape extends Rect {
  geometry: NodeGeometry
  /** a 'polygon' outline, as fractions of the shape's box */
  points?: [number, number][]
  /** an index into the theme's accents */
  accent: number
  opacity: number
  /** degrees: a right-to-left diagram's arrow shapes are turned round */
  rotation?: number
}

export interface DiagramText extends Rect {
  align: 'center' | 'left' | 'right'
  fontSize: number
  /** dark text (on a half-transparent fill), else light text on the accent */
  dark: boolean
}

export interface DiagramNodeItem {
  nodeId: string
  level: number
  /** absent for a node drawn as a text line only */
  shape?: DiagramShape
  text: DiagramText
  picture?: Rect
}

export type DiagramConnector =
  | ({ kind: 'arrow'; rotation: number } & Rect)
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number }

export interface DiagramLayoutResult {
  /** the drawn nodes, in outline order */
  nodes: DiagramNodeItem[]
  connectors: DiagramConnector[]
}

type Look = {
  geometry: NodeGeometry
  accent: number
  opacity?: number
  dark?: boolean
  points?: [number, number][]
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const fontFor = (w: number, h: number) => clamp(Math.min(h / 3, w / 7), 10, 40)

/** what a layout builds into */
class Out {
  nodes: DiagramNodeItem[] = []
  connectors: DiagramConnector[] = []
  readonly src: readonly DiagramNode[]
  // no parameter property: Node reads this file as it is (tools/verify-mp4.mjs)
  constructor(src: readonly DiagramNode[]) {
    this.src = src
  }

  /** the descendants of `i`, in outline order */
  below(i: number): number[] {
    const out: number[] = []
    const end = subtreeEnd(this.src, i)
    for (let j = i + 1; j < end; j++) out.push(j)
    return out
  }

  /**
   * Node `i` drawn as `look` in `box`, its text in `inner` (default: the box less a margin),
   * its descendants as text lines under its title there.
   */
  block(i: number, box: Rect, look: Look, fontSize: number, inner?: Rect, lines = this.below(i)) {
    const node = this.src[i]!
    const pad = Math.min(box.width, box.height) * 0.08
    let area = inner ?? {
      x: box.x + pad,
      y: box.y + pad,
      width: box.width - 2 * pad,
      height: box.height - 2 * pad,
    }
    let picture: Rect | undefined
    if (node.picture) {
      const side = Math.min(area.height, area.width * 0.4)
      picture = { x: area.x, y: area.y + (area.height - side) / 2, width: side, height: side }
      area = { ...area, x: area.x + side + pad / 2, width: area.width - side - pad / 2 }
    }
    const dark = look.dark ?? false
    const titleH = lines.length ? Math.min(area.height * 0.45, fontSize * 1.8) : area.height
    this.nodes.push({
      nodeId: node.id,
      level: node.level,
      shape: {
        ...box,
        geometry: look.geometry,
        accent: look.accent,
        opacity: look.opacity ?? 1,
        ...(look.points ? { points: look.points } : {}),
      },
      text: { ...area, height: titleH, align: 'center', fontSize, dark },
      ...(picture ? { picture } : {}),
    })
    if (lines.length)
      this.lines(
        lines,
        { ...area, y: area.y + titleH, height: area.height - titleH },
        fontSize * 0.8,
        dark,
        node.level,
      )
  }

  /** text-only nodes stacked in `area`, indented by level below `base` */
  lines(lines: number[], area: Rect, fontSize: number, dark: boolean, base: number) {
    const h = area.height / Math.max(1, lines.length)
    const size = Math.min(fontSize, h / 1.3)
    lines.forEach((j, k) => {
      const node = this.src[j]!
      const indent = Math.min(area.width / 3, (node.level - base - 1) * size)
      this.nodes.push({
        nodeId: node.id,
        level: node.level,
        text: {
          x: area.x + indent,
          y: area.y + k * h,
          width: area.width - indent,
          height: h,
          align: 'left',
          fontSize: size,
          dark,
        },
      })
    })
  }

  line(x1: number, y1: number, x2: number, y2: number) {
    this.connectors.push({ kind: 'line', x1, y1, x2, y2 })
  }

  /** a right arrow of `w` × `h` centred on (cx, cy), turned `rotation` degrees */
  arrow(cx: number, cy: number, w: number, h: number, rotation = 0) {
    this.connectors.push({
      kind: 'arrow',
      x: cx - w / 2,
      y: cy - h / 2,
      width: w,
      height: h,
      rotation,
    })
  }
}

/** the square inside a circle */
const inscribed = (c: Rect): Rect => {
  const s = c.width * 0.7
  return { x: c.x + (c.width - s) / 2, y: c.y + (c.height - s) / 2, width: s, height: s }
}

const circleAt = (cx: number, cy: number, d: number): Rect => ({
  x: cx - d / 2,
  y: cy - d / 2,
  width: d,
  height: d,
})

type LayoutFn = (o: Out, roots: number[], W: number, H: number) => void

const basicList: LayoutFn = (o, roots, W, H) => {
  const n = roots.length
  const gap = Math.min(W, H) * 0.04
  let cols = 1
  let best = Infinity
  for (let c = 1; c <= n; c++) {
    const rows = Math.ceil(n / c)
    const ratio = (W - gap * (c - 1)) / c / ((H - gap * (rows - 1)) / rows)
    const score = Math.abs(Math.log(ratio / 1.5))
    if (score < best) [best, cols] = [score, c]
  }
  const rows = Math.ceil(n / cols)
  const w = (W - gap * (cols - 1)) / cols
  const h = (H - gap * (rows - 1)) / rows
  const fs = fontFor(w, h)
  roots.forEach((i, k) =>
    o.block(
      i,
      { x: (k % cols) * (w + gap), y: Math.floor(k / cols) * (h + gap), width: w, height: h },
      { geometry: 'rounded-rect', accent: 0 },
      fs,
    ),
  )
}

const verticalBulletList: LayoutFn = (o, roots, W, H) => {
  const LINE = 0.55
  // the gaps together take at most a quarter of the height, however many bars
  const gap = Math.min(H * 0.03, H / (4 * roots.length))
  const weight = roots.reduce((s, i) => s + 1 + o.below(i).length * LINE, 0)
  const unit = (H - gap * (roots.length - 1)) / weight
  const fs = fontFor(W, unit)
  let y = 0
  for (const i of roots) {
    const lines = o.below(i)
    o.block(
      i,
      { x: 0, y, width: W, height: unit },
      { geometry: 'rounded-rect', accent: 0 },
      fs,
      undefined,
      [],
    )
    y += unit
    if (lines.length) {
      const h = lines.length * unit * LINE
      o.lines(
        lines,
        { x: W * 0.04, y, width: W * 0.96, height: h },
        fs * 0.8,
        true,
        o.src[i]!.level,
      )
      y += h
    }
    y += gap
  }
}

const basicProcess: LayoutFn = (o, roots, W, H) => {
  const n = roots.length
  // arrows and gaps take at most 40 % of a step, so many steps still leave boxes
  const a = n > 1 ? Math.min(W * 0.05, (W / n) * 0.25) : 0
  const g = a * 0.3
  const w = (W - (n - 1) * (a + 2 * g)) / n
  const deepest = Math.max(...roots.map((i) => o.below(i).length))
  const h = Math.min(H, w * (0.6 + 0.15 * deepest))
  const y = (H - h) / 2
  const fs = fontFor(w, Math.min(h, w * 0.6))
  roots.forEach((i, k) => {
    const x = k * (w + a + 2 * g)
    o.block(i, { x, y, width: w, height: h }, { geometry: 'rect', accent: 0 }, fs)
    if (k < n - 1) o.arrow(x + w + g + a / 2, H / 2, a, a * 1.2)
  })
}

const chevronProcess: LayoutFn = (o, roots, W, H) => {
  const n = roots.length
  const OVERLAP = 0.2
  const w = W / (n - (n - 1) * OVERLAP)
  const withLines = roots.some((i) => o.below(i).length)
  const h = Math.min(withLines ? H * 0.35 : H, w * 0.4)
  const y = withLines ? 0 : (H - h) / 2
  const fs = fontFor(w * 0.6, h)
  roots.forEach((i, k) => {
    const x = k * w * (1 - OVERLAP)
    const box = { x, y, width: w, height: h }
    const inner = { x: x + w * 0.2, y: y + h * 0.1, width: w * 0.6, height: h * 0.8 }
    o.block(i, box, { geometry: k === 0 ? 'pentagon-arrow' : 'chevron', accent: 0 }, fs, inner, [])
    const lines = o.below(i)
    if (lines.length)
      o.lines(
        lines,
        { x: x + w * 0.1, y: y + h * 1.1, width: w * 0.7, height: H - h * 1.1 },
        fs * 0.8,
        true,
        o.src[i]!.level,
      )
  })
}

const basicCycle: LayoutFn = (o, roots, W, H) => {
  const n = roots.length
  const S = Math.min(W, H)
  const [cx, cy] = [W / 2, H / 2]
  if (n === 1) {
    const c = circleAt(cx, cy, S * 0.6)
    return o.block(
      roots[0]!,
      c,
      { geometry: 'ellipse', accent: 0 },
      fontFor(c.width, c.height / 2),
      inscribed(c),
    )
  }
  const sin = Math.sin(Math.PI / n)
  const d = Math.min(S * 0.4, (S * sin) / (1.15 + sin))
  const r = (S - d) / 2
  const fs = fontFor(d * 0.7, d * 0.35)
  roots.forEach((i, k) => {
    const a = -Math.PI / 2 + (k * 2 * Math.PI) / n
    const c = circleAt(cx + r * Math.cos(a), cy + r * Math.sin(a), d)
    o.block(i, c, { geometry: 'ellipse', accent: 0 }, fs, inscribed(c))
    const m = a + Math.PI / n
    const s = d * 0.3
    o.arrow(
      cx + r * Math.cos(m),
      cy + r * Math.sin(m),
      s,
      s * 0.8,
      ((m + Math.PI / 2) * 180) / Math.PI,
    )
  })
}

const orgChart: LayoutFn = (o, roots, W, H) => {
  const src = o.src
  const counted = new Map<number, number>()
  const leaves = (i: number): number => {
    let n = counted.get(i)
    if (n === undefined) {
      const kids = childIndexes(src, i)
      n = kids.length ? kids.reduce((s, j) => s + leaves(j), 0) : 1
      counted.set(i, n)
    }
    return n
  }
  const total = roots.reduce((s, i) => s + leaves(i), 0)
  const depth = Math.max(...src.map((n) => n.level)) + 1
  const cw = W / total
  const w = Math.min(cw * 0.85, W * 0.35)
  const h = Math.min(H / (depth + (depth - 1) * 0.6), w * 0.6)
  const vg = depth > 1 ? (H - depth * h) / (depth - 1) : 0
  const fs = fontFor(w, h)
  /** places `i`'s subtree from leaf column `col`; returns its centre x */
  const place = (i: number, col: number): number => {
    const kids = childIndexes(src, i)
    const y = src[i]!.level * (h + vg)
    let cx: number
    if (!kids.length) cx = (col + 0.5) * cw
    else {
      const centres: number[] = []
      let c = col
      for (const j of kids) {
        centres.push(place(j, c))
        c += leaves(j)
      }
      cx = (centres[0]! + centres[centres.length - 1]!) / 2
      const mid = y + h + vg / 2
      o.line(cx, y + h, cx, mid)
      if (kids.length > 1) o.line(centres[0]!, mid, centres[centres.length - 1]!, mid)
      for (const c2 of centres) o.line(c2, mid, c2, y + h + vg)
    }
    o.block(
      i,
      { x: cx - w / 2, y, width: w, height: h },
      { geometry: 'rect', accent: 0 },
      fs,
      undefined,
      [],
    )
    return cx
  }
  let col = 0
  for (const i of roots) {
    place(i, col)
    col += leaves(i)
  }
}

const basicPyramid: LayoutFn = (o, roots, W, H) => {
  const n = roots.length
  const h = H / n
  const fs = fontFor(W / 2, h)
  roots.forEach((i, k) => {
    const wt = (W * k) / n
    const wb = (W * (k + 1)) / n
    const inset = (1 - wt / wb) / 2
    const box = { x: (W - wb) / 2, y: k * h, width: wb, height: h }
    // the text sits where the band is wide enough: its lower part, at the middle width
    const tw = k === 0 ? wb * 0.5 : ((wt + wb) / 2) * 0.8
    const inner = {
      x: (W - tw) / 2,
      y: box.y + (k === 0 ? h * 0.4 : h * 0.1),
      width: tw,
      height: k === 0 ? h * 0.55 : h * 0.8,
    }
    o.block(
      i,
      box,
      {
        geometry: 'polygon',
        accent: 0,
        points: [
          [inset, 0],
          [1 - inset, 0],
          [1, 1],
          [0, 1],
        ],
      },
      fs,
      inner,
    )
  })
}

const basicMatrix: LayoutFn = (o, roots, W, H) => {
  const gap = Math.min(W, H) * 0.03
  const w = (W - gap) / 2
  const h = (H - gap) / 2
  const fs = fontFor(w, h)
  roots
    .slice(0, 4)
    .forEach((i, k) =>
      o.block(
        i,
        { x: (k % 2) * (w + gap), y: Math.floor(k / 2) * (h + gap), width: w, height: h },
        { geometry: 'rounded-rect', accent: k },
        fs,
      ),
    )
}

const basicVenn: LayoutFn = (o, roots, W, H) => {
  const n = roots.length
  const look = (k: number) => ({
    geometry: 'ellipse' as const,
    accent: k,
    opacity: 0.5,
    dark: true,
  })
  const [cx, cy] = [W / 2, H / 2]
  if (n === 1) {
    const c = circleAt(cx, cy, Math.min(W, H) * 0.8)
    return o.block(roots[0]!, c, look(0), fontFor(c.width, c.height / 2), inscribed(c))
  }
  const OVERLAP = 0.65
  let d: number
  let centres: [number, number][]
  if (n === 2) {
    d = Math.min(H, W / (1 + OVERLAP))
    centres = [
      [cx - (d * OVERLAP) / 2, cy],
      [cx + (d * OVERLAP) / 2, cy],
    ]
  } else {
    const sin = Math.sin(Math.PI / n)
    d = Math.min(W, H) / (1 + OVERLAP / sin)
    const r = (d * OVERLAP) / (2 * sin)
    centres = roots.map((_, k) => {
      const a = -Math.PI / 2 + (k * 2 * Math.PI) / n
      return [cx + r * Math.cos(a), cy + r * Math.sin(a)]
    })
  }
  const fs = fontFor(d * 0.5, d * 0.3)
  roots.forEach((i, k) => {
    const [x, y] = centres[k]!
    const c = circleAt(x, y, d)
    // the text in the circle's outer part, away from the ring's centre
    const len = Math.hypot(x - cx, y - cy) || 1
    const [ux, uy] = [(x - cx) / len, (y - cy) / len]
    const tw = d * 0.5
    const th = d * 0.36
    const inner = {
      x: x + ux * d * 0.2 - tw / 2,
      y: y + uy * d * 0.2 - th / 2,
      width: tw,
      height: th,
    }
    o.block(i, c, look(k), fs, inner)
  })
}

const radial: LayoutFn = (o, roots, W, H) => {
  const centre = roots[0]!
  const kids = childIndexes(o.src, centre)
  const k = kids.length
  const S = Math.min(W, H)
  const [cx, cy] = [W / 2, H / 2]
  if (!k) {
    const c = circleAt(cx, cy, S * 0.5)
    return o.block(
      centre,
      c,
      { geometry: 'ellipse', accent: 0 },
      fontFor(c.width * 0.7, c.height * 0.35),
      inscribed(c),
      [],
    )
  }
  const sin = k > 1 ? Math.sin(Math.PI / k) : 1
  const ds = Math.min(S / 3.45, (S * sin) / (1.1 + sin))
  const dc = ds * 1.25
  const R = (S - ds) / 2
  const fs = fontFor(ds * 0.7, ds * 0.35)
  o.block(
    centre,
    circleAt(cx, cy, dc),
    { geometry: 'ellipse', accent: 0 },
    fs,
    inscribed(circleAt(cx, cy, dc)),
    [],
  )
  kids.forEach((j, n) => {
    const a = -Math.PI / 2 + (n * 2 * Math.PI) / k
    const [ux, uy] = [Math.cos(a), Math.sin(a)]
    const c = circleAt(cx + R * ux, cy + R * uy, ds)
    o.line(cx + (ux * dc) / 2, cy + (uy * dc) / 2, cx + ux * (R - ds / 2), cy + uy * (R - ds / 2))
    o.block(j, c, { geometry: 'ellipse', accent: 0 }, fs, inscribed(c))
  })
}

const LAYOUTS: Record<OfficeLayout, LayoutFn> = {
  'basic-list': basicList,
  'vertical-bullet-list': verticalBulletList,
  'basic-process': basicProcess,
  'chevron-process': chevronProcess,
  'basic-cycle': basicCycle,
  'org-chart': orgChart,
  'basic-pyramid': basicPyramid,
  'basic-matrix': basicMatrix,
  'basic-venn': basicVenn,
  radial,
}

/** a mind map or a flowchart laid out in a `width` × `height` box at 0, 0 */
export function layoutGraph(diagram: Diagram, width: number, height: number): Graph {
  const [w, h] = [Math.max(1, width), Math.max(1, height)]
  const { nodes, hides } = shownNodes(diagram.nodes)
  return fitGraph(
    diagram.layout === 'mind-map'
      ? mindMap(nodes, hides)
      : flowchart(nodes, diagram.layout === 'flowchart-right', w, h, hides),
    w,
    h,
    isRightToLeft(diagram),
  )
}

/** whether the children of `nodeId` are drawn to its left: a mind map grows to both sides */
export function growsLeft(diagram: Diagram, nodeId: string): boolean {
  if (diagram.layout === 'mind-map') {
    const { boxes } = layoutGraph(diagram, 1000, 1000)
    const root = boxes[0]!
    const own = boxes.find((b) => b.node.id === nodeId) ?? root
    if (own !== root) return own.x < root.x
  }
  return isRightToLeft(diagram)
}

/** the mirror image of a layout in a box `width` wide */
function mirrored({ nodes, connectors }: DiagramLayoutResult, width: number): DiagramLayoutResult {
  return {
    nodes: nodes.map(({ shape, text, picture, ...n }) => ({
      ...n,
      ...(shape
        ? {
            shape: {
              ...flipped(shape, width),
              // turned, not flipped, as PowerPoint does: they are the same above and below
              ...(/^(chevron|pentagon-arrow)$/.test(shape.geometry) ? { rotation: 180 } : {}),
            },
          }
        : {}),
      text: { ...flipped(text, width), align: text.align === 'left' ? 'right' : text.align },
      ...(picture ? { picture: flipped(picture, width) } : {}),
    })),
    connectors: connectors.map((c) =>
      c.kind === 'arrow'
        ? { ...flipped(c, width), rotation: (540 - c.rotation) % 360 }
        : { ...c, x1: width - c.x1, x2: width - c.x2 },
    ),
  }
}

/** a diagram in one of Office's layouts laid out in a `width` × `height` box at 0, 0 */
export function layoutDiagram(
  diagram: Diagram,
  width: number,
  height: number,
): DiagramLayoutResult {
  const o = new Out(diagram.nodes)
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  LAYOUTS[diagram.layout as OfficeLayout](o, childIndexes(diagram.nodes, -1), w, h)
  // org chart places children before their parent; every layout reports outline order
  const order = new Map(diagram.nodes.map((n, i) => [n.id, i]))
  o.nodes.sort((a, b) => order.get(a.nodeId)! - order.get(b.nodeId)!)
  const out = { nodes: o.nodes, connectors: o.connectors }
  return isRightToLeft(diagram) ? mirrored(out, w) : out
}
