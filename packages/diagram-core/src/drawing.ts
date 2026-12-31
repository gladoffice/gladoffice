// SPDX-License-Identifier: Apache-2.0
// A laid-out diagram as flat shapes in PowerPoint's default look, for the editors that draw
// it as a picture of shapes (Docs) and for the Word drawing part (docs/spec/smartart.md,
// PowerPoint and Word). The artboard element builds its own children from the same colours.
import { firstStrongDir } from '@gladoffice/platform/text-direction'
import type { GraphLink, Point } from './graph'
import { layoutDiagram, layoutGraph, type Rect } from './layout'
import { isGraphLayout, type Diagram } from './model'
import { boxColors, linkColor, OFFICE_PALETTE, type DiagramPalette } from './palette'

/** the Office theme's accents and the look's other colours (document content, the same in both UI themes) */
export const DIAGRAM_COLORS = {
  accents: OFFICE_PALETTE.accents.slice(0, 5),
  arrow: '#B4C7E7',
  outline: '#FFFFFF',
  ink: '#262626',
  light: '#FFFFFF',
} as const

export const accentColor = (accent: number) =>
  DIAGRAM_COLORS.accents[accent % DIAGRAM_COLORS.accents.length]!

/** one drawn shape, in px; colours as hex without '#' (Word's DrawingML spelling) */
export interface DrawnShape {
  xPx: number
  yPx: number
  wPx: number
  hPx: number
  /** a DrawingML preset; absent with `points` (a custom outline) */
  prst?: string
  /** a line from the top right to the bottom left */
  flipH?: boolean
  /** a custom outline, fractions of the box */
  points?: [number, number][]
  fillHex?: string
  /** 0–1, for the fill */
  fillAlpha?: number
  lnHex?: string
  lnWPx?: number
  texts?: string[]
  /** its paragraphs run from right to left */
  rtl?: boolean
  fontSizePt?: number
  textColorHex?: string
  align?: 'center' | 'left' | 'right'
  rotDeg?: number
  /** the node's picture (a `data:image` URL), filling the shape */
  imageDataUrl?: string
  /** the node it draws */
  nodeId?: string
}

const PRESET = {
  rect: 'rect',
  'rounded-rect': 'roundRect',
  ellipse: 'ellipse',
  chevron: 'chevron',
  'pentagon-arrow': 'homePlate',
} as const

const hex = (c: string) => c.slice(1)
const r2 = (v: number) => Math.round(v * 100) / 100

const place = (r: Rect) => ({ xPx: r2(r.x), yPx: r2(r.y), wPx: r2(r.width), hPx: r2(r.height) })
const halfPoints = (px: number) => Math.round(px * 0.75 * 2) / 2
const written = (text: string) => ({
  texts: text.split('\n'),
  ...(firstStrongDir(text) === 'rtl' ? { rtl: true } : {}),
})

const GRAPH_PRESET = {
  rect: 'flowChartProcess',
  'rounded-rect': 'roundRect',
  terminator: 'flowChartTerminator',
  diamond: 'flowChartDecision',
} as const

/** a link as one outline, its arrow with it: what draws a flat shape draws no thick path */
function linkShape(link: GraphLink, palette: DiagramPalette): DrawnShape {
  const along = link.kind === 'curved' ? curvePoints(link) : link.points.slice()
  const half = link.width / 2
  const head = link.arrow ? link.width * 4.5 : 0
  const tip = along.at(-1)!
  const [px, py] = along.at(-2)!
  const last = Math.hypot(tip[0] - px, tip[1] - py) || 1
  const [ux, uy] = [(tip[0] - px) / last, (tip[1] - py) / last]
  const neck: Point = [tip[0] - ux * Math.min(head, last), tip[1] - uy * Math.min(head, last)]
  if (head) along[along.length - 1] = neck
  const sides: [Point[], Point[]] = [[], []]
  along.forEach(([x, y], i) => {
    const [a, b] = [along[Math.max(0, i - 1)]!, along[Math.min(along.length - 1, i + 1)]!]
    const unit = (p: Point, q: Point): Point => {
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1
      return [(q[0] - p[0]) / l, (q[1] - p[1]) / l]
    }
    const before = unit(i ? a : [x, y], i ? [x, y] : b)
    const after = unit(i < along.length - 1 ? [x, y] : a, i < along.length - 1 ? b : [x, y])
    // the corner of the two segments' edges
    const turn = 1 + before[0] * after[0] + before[1] * after[1]
    const [nx, ny] = [-(before[1] + after[1]) / turn, (before[0] + after[0]) / turn]
    sides[0].push([x + nx * half, y + ny * half])
    sides[1].push([x - nx * half, y - ny * half])
  })
  const wing = head * 0.45
  const barbs: Point[] = head
    ? [[neck[0] - uy * wing, neck[1] + ux * wing], tip, [neck[0] + uy * wing, neck[1] - ux * wing]]
    : []
  const outline = [...sides[0], ...barbs, ...sides[1].reverse()]
  const [xs, ys] = [outline.map((p) => p[0]), outline.map((p) => p[1])]
  const [x, y] = [Math.min(...xs), Math.min(...ys)]
  const [w, h] = [Math.max(...xs) - x || 1, Math.max(...ys) - y || 1]
  return {
    ...place({ x, y, width: w, height: h }),
    points: outline.map(([a, b]) => [(a - x) / w, (b - y) / h]),
    fillHex: hex(linkColor(link, palette)),
  }
}

/** a mind map's curve, level at both ends, as the artboard's curved connector */
function curvePoints({ points }: GraphLink): Point[] {
  const [[x0, y0], [x1, y1]] = [points[0]!, points.at(-1)!]
  return Array.from({ length: 17 }, (_, i) => {
    const t = i / 16
    const ease = t * t * (3 - 2 * t)
    return [x0 + (x1 - x0) * (1.5 * t * (1 - t) + t * t * t), y0 + (y1 - y0) * ease]
  })
}

function graphDrawing(
  diagram: Diagram,
  width: number,
  height: number,
  palette: DiagramPalette,
): DrawnShape[] {
  const graph = layoutGraph(diagram, width, height)
  const shapes = graph.links.map((link) => linkShape(link, palette))
  for (const box of graph.boxes) {
    const colors = boxColors(box, palette)
    const inBox = (r: Rect) => place({ ...r, x: box.x + r.x, y: box.y + r.y })
    const nodeId = box.node.id
    shapes.push({
      ...place(box),
      prst: GRAPH_PRESET[box.geometry],
      fillHex: hex(colors.fill),
      lnHex: hex(colors.stroke),
      lnWPx: r2(Math.max(0.75, box.font * 0.08)),
      nodeId,
    })
    if (box.picture)
      shapes.push({ ...inBox(box.picture), prst: 'rect', imageDataUrl: box.node.picture!, nodeId })
    shapes.push({
      ...inBox(box.text),
      prst: 'rect',
      ...written(box.node.text),
      fontSizePt: halfPoints(box.font),
      textColorHex: hex(colors.text),
      align: 'center',
      nodeId,
    })
  }
  for (const label of graph.labels)
    shapes.push({
      ...place(label),
      prst: 'rect',
      ...written(label.text),
      fontSizePt: halfPoints(label.fontSize),
      textColorHex: hex(palette.ink),
      align: label.align,
    })
  return shapes
}

/** the diagram laid out in a `width` × `height` px box: shapes under their text, then connectors;
 * a mind map or a flowchart in the colours of `palette` */
export function diagramDrawing(
  diagram: Diagram,
  width: number,
  height: number,
  palette = OFFICE_PALETTE,
): DrawnShape[] {
  if (isGraphLayout(diagram.layout)) return graphDrawing(diagram, width, height, palette)
  const out = layoutDiagram(diagram, width, height)
  const text = new Map(diagram.nodes.map((n) => [n.id, n.text]))
  const picture = new Map(diagram.nodes.map((n) => [n.id, n.picture]))
  const shapes: DrawnShape[] = []
  for (const c of out.connectors)
    if (c.kind === 'arrow')
      shapes.push({
        xPx: r2(c.x),
        yPx: r2(c.y),
        wPx: r2(c.width),
        hPx: r2(c.height),
        prst: 'rightArrow',
        fillHex: hex(DIAGRAM_COLORS.arrow),
        ...(c.rotation ? { rotDeg: r2(c.rotation) } : {}),
      })
    else
      shapes.push({
        xPx: r2(Math.min(c.x1, c.x2)),
        yPx: r2(Math.min(c.y1, c.y2)),
        wPx: r2(Math.abs(c.x2 - c.x1)),
        hPx: r2(Math.abs(c.y2 - c.y1)),
        prst: 'line',
        lnHex: hex(DIAGRAM_COLORS.accents[0]!),
        lnWPx: 2,
        ...((c.x2 - c.x1) * (c.y2 - c.y1) < 0 ? { flipH: true } : {}),
      })
  for (const item of out.nodes) {
    const s = item.shape
    if (s)
      shapes.push({
        xPx: r2(s.x),
        yPx: r2(s.y),
        wPx: r2(s.width),
        hPx: r2(s.height),
        ...(s.geometry === 'polygon' ? { points: s.points ?? [] } : { prst: PRESET[s.geometry] }),
        fillHex: hex(accentColor(s.accent)),
        ...(s.opacity < 1 ? { fillAlpha: s.opacity } : {}),
        ...(s.rotation ? { rotDeg: s.rotation } : {}),
        lnHex: hex(DIAGRAM_COLORS.outline),
        lnWPx: 2,
        nodeId: item.nodeId,
      })
    const p = item.picture
    const src = picture.get(item.nodeId)
    if (p && src)
      shapes.push({
        xPx: r2(p.x),
        yPx: r2(p.y),
        wPx: r2(p.width),
        hPx: r2(p.height),
        prst: 'rect',
        imageDataUrl: src,
        nodeId: item.nodeId,
      })
    const t = item.text
    shapes.push({
      xPx: r2(t.x),
      yPx: r2(t.y),
      wPx: r2(t.width),
      hPx: r2(t.height),
      prst: 'rect',
      ...written(text.get(item.nodeId) ?? ''),
      fontSizePt: halfPoints(t.fontSize),
      textColorHex: hex(t.dark || !s ? DIAGRAM_COLORS.ink : DIAGRAM_COLORS.light),
      align: t.align,
      nodeId: item.nodeId,
    })
  }
  return shapes
}
