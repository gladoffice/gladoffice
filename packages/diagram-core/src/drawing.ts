// SPDX-License-Identifier: Apache-2.0
// A laid-out diagram as flat shapes in PowerPoint's default look, for the editors that draw
// it as a picture of shapes (Docs) and for the Word drawing part (docs/spec/smartart.md,
// PowerPoint and Word). The artboard element builds its own children from the same colours.
import { layoutDiagram } from './layout'
import type { Diagram } from './model'

/** the Office theme's accents and the look's other colours (document content, the same in both UI themes) */
export const DIAGRAM_COLORS = {
  accents: ['#4472C4', '#ED7D31', '#A5A5A5', '#FFC000', '#5B9BD5'],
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
  fontSizePt?: number
  textColorHex?: string
  align?: 'center' | 'left'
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

/** outlines of the presets a box radius cannot draw, in fractions of the box */
const PRESET_OUTLINES: Record<string, [number, number][]> = {
  chevron: [
    [0, 0],
    [0.75, 0],
    [1, 0.5],
    [0.75, 1],
    [0, 1],
    [0.25, 0.5],
  ],
  homePlate: [
    [0, 0],
    [0.8, 0],
    [1, 0.5],
    [0.8, 1],
    [0, 1],
  ],
  rightArrow: [
    [0, 0.25],
    [0.6, 0.25],
    [0.6, 0],
    [1, 0.5],
    [0.6, 1],
    [0.6, 0.75],
    [0, 0.75],
  ],
}

/** a drawn shape's outline as a polygon (fractions of its box), when a box cannot draw it */
export const shapeOutline = (
  s: Pick<DrawnShape, 'points' | 'prst'>,
): [number, number][] | undefined => s.points ?? (s.prst ? PRESET_OUTLINES[s.prst] : undefined)

/** the diagram laid out in a `width` × `height` px box: shapes under their text, then connectors */
export function diagramDrawing(diagram: Diagram, width: number, height: number): DrawnShape[] {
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
        lnHex: hex(DIAGRAM_COLORS.accents[0]),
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
      texts: (text.get(item.nodeId) ?? '').split('\n'),
      fontSizePt: Math.round(t.fontSize * 0.75 * 2) / 2,
      textColorHex: hex(t.dark || !s ? DIAGRAM_COLORS.ink : DIAGRAM_COLORS.light),
      align: t.align,
      nodeId: item.nodeId,
    })
  }
  return shapes
}
