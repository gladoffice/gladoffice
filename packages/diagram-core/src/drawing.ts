// SPDX-License-Identifier: Apache-2.0
// A laid-out diagram as flat shapes in PowerPoint's default look, for the editors that draw
// it as a picture of shapes (Docs) and for the Word drawing part (docs/spec/smartart.md,
// PowerPoint and Word). The artboard element builds its own children from the same colours.
import { rtlParagraphs } from '@gladoffice/platform/text-direction'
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
  /** a line or a curve from the top right to the bottom left */
  flipH?: boolean
  /** a custom outline, fractions of the box */
  points?: [number, number][]
  fillHex?: string
  /** 0–1, for the fill */
  fillAlpha?: number
  lnHex?: string
  lnWPx?: number
  texts?: string[]
  /** `texts` with their directions, when one runs from right to left */
  paras?: { text: string; rtl?: boolean }[]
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
const written = (text: string): Pick<DrawnShape, 'texts' | 'paras'> => {
  const texts = text.split('\n')
  const rtl = rtlParagraphs(texts)
  if (!rtl.includes(true)) return { texts }
  return {
    texts,
    paras: texts.map((line, i) => ({ text: line, ...(rtl[i] ? { rtl: true } : {}) })),
  }
}

/** a line, or a mind map's curve, between two points */
const lineShape = (
  [x1, y1]: Point,
  [x2, y2]: Point,
  lnHex: string,
  lnWPx: number,
  prst = 'line',
): DrawnShape => ({
  xPx: r2(Math.min(x1, x2)),
  yPx: r2(Math.min(y1, y2)),
  wPx: r2(Math.abs(x2 - x1)),
  hPx: r2(Math.abs(y2 - y1)),
  prst,
  lnHex,
  lnWPx,
  ...((x2 - x1) * (y2 - y1) < 0 ? { flipH: true } : {}),
})

const GRAPH_PRESET = {
  rect: 'flowChartProcess',
  'rounded-rect': 'roundRect',
  terminator: 'flowChartTerminator',
  diamond: 'flowChartDecision',
} as const

/** a link as presets that a reopened Word file still says: its segments, and a triangle as head */
function linkShapes(link: GraphLink, palette: DiagramPalette): DrawnShape[] {
  const { points, width } = link
  const color = hex(linkColor(link, palette))
  const segment = (from: Point, to: Point, prst?: string) =>
    lineShape(from, to, color, r2(width), prst)
  const tip = points.at(-1)!
  if (link.kind === 'curved') return [segment(points[0]!, tip, 'curvedConnector3')]
  const last = points.length - 1
  const head = link.arrow ? width * 4.5 : 0
  const shapes = points.slice(1).map((to, i) => {
    const from = points[i]!
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1
    const [ux, uy] = [(to[0] - from[0]) / length, (to[1] - from[1]) / length]
    // half the width further at a corner, which two flat ends would leave open
    const start = i ? -width / 2 : 0
    const end = i + 1 < last ? length + width / 2 : Math.max(start, length - head)
    return segment(
      [from[0] + ux * start, from[1] + uy * start],
      [from[0] + ux * end, from[1] + uy * end],
    )
  })
  if (head) {
    const [px, py] = points[last - 1]!
    const length = Math.hypot(tip[0] - px, tip[1] - py) || 1
    const [ux, uy] = [(tip[0] - px) / length, (tip[1] - py) / length]
    const [w, h] = [head * 0.9, Math.min(head, length)]
    const middle = [tip[0] - (ux * h) / 2, tip[1] - (uy * h) / 2] as const
    shapes.push({
      ...place({ x: middle[0] - w / 2, y: middle[1] - h / 2, width: w, height: h }),
      prst: 'triangle',
      fillHex: color,
      // the preset points up
      rotDeg: r2(((Math.atan2(uy, ux) * 180) / Math.PI + 450) % 360),
    })
  }
  return shapes
}

function graphDrawing(
  diagram: Diagram,
  width: number,
  height: number,
  palette: DiagramPalette,
): DrawnShape[] {
  const graph = layoutGraph(diagram, width, height)
  const shapes = graph.links.flatMap((link) => linkShapes(link, palette))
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
    else shapes.push(lineShape([c.x1, c.y1], [c.x2, c.y2], hex(DIAGRAM_COLORS.accents[0]!), 2))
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
