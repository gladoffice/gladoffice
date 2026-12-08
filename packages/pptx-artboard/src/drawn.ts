// SPDX-License-Identifier: Apache-2.0
/**
 * Drawn lines for PowerPoint (docs/spec/editors.md, Drawn and compound lines): the pieces
 * the canvas draws (artboard utils/drawn.ts) as a freeform filled with the stroke colour,
 * or for a realistic kind one freeform per layer in the layer's colour (grouped by the
 * export). The freeform's box is the element's box grown evenly to hold the drawing, so
 * it turns about the same centre; a drawing over 6000 points drops its finest layers,
 * then is simplified, until it fits.
 */
import {
  drawnGeometry,
  type DrawnTone,
  scalePath,
  shapeGeometry,
  shapeSketch,
  simplifyDrawn,
  type LineCap,
  type LineElement,
  type ShapeElement,
} from '@gladoffice/artboard/model'
import { emu } from './units'

/** the most points a drawn freeform holds */
const FREEFORM_POINTS = 6000

export interface Freeform {
  /** the box in page px */
  x: number
  y: number
  width: number
  height: number
  /** painted in order: pieces of rings in the box's px; a plain kind has one body layer */
  layers: FreeformLayer[]
  /** crayon's translucency */
  opacity: number
}

export interface FreeformLayer {
  tone: DrawnTone
  alpha: number
  pieces: number[][][]
}

/** a drawn line: its drawing and end caps, squashed into its box as the canvas draws it */
export function drawnLineFreeform(el: LineElement): Freeform | null {
  if (!el.strokeKind || !(el.strokeWidth > 0) || el.connector) return null
  const sw = el.strokeWidth
  // LineBody's viewBox, stretched over the element's box
  const w = Math.max(el.width, 1)
  const h = Math.max(el.height, sw + 2)
  const y = h / 2
  const size = Math.max(sw * 3, 10)
  const inset = (cap: LineCap) => (cap === 'none' ? 0 : size * 0.55)
  const g = simplifyDrawn(
    drawnGeometry({
      id: el.id,
      kind: el.strokeKind,
      params: el.strokeParams,
      width: sw,
      d: `M${inset(el.startCap)} ${y}L${w - inset(el.endCap)} ${y}`,
      dash: el.strokeStyle,
      compound: el.strokeCompound,
      rotation: el.rotation,
      passes: el.strokePasses,
    }),
    FREEFORM_POINTS,
  )
  const caps = [
    ...capRings(el.startCap, 0, y, -1, size, sw),
    ...capRings(el.endCap, w, y, 1, size, sw),
  ]
  const layers: FreeformLayer[] = g.layers.map((l) => ({
    tone: l.tone,
    alpha: l.alpha,
    pieces: l.pieces,
  }))
  // the ends go with a plain kind's pieces, over a layered one
  if (layers.length === 1 && layers[0]!.tone === 'body' && layers[0]!.alpha >= 1)
    layers[0] = { ...layers[0]!, pieces: [...layers[0]!.pieces, ...caps] }
  else if (caps.length) layers.push({ tone: 'body', alpha: 1, pieces: caps })
  const squash = (pieces: number[][][]) =>
    pieces.map((piece) =>
      piece.map((ring) => ring.map((v, i) => (i % 2 ? (v * el.height) / h : (v * el.width) / w))),
    )
  return grown(
    el,
    layers.map((l) => ({ ...l, pieces: squash(l.pieces) })),
    g.opacity,
  )
}

/** a shape's drawn outline, flipped as the shape is (the freeform takes its flips) */
export function drawnOutlineFreeform(el: ShapeElement): Freeform | null {
  if (!el.strokeKind || !(el.strokeWidth > 0)) return null
  const geometry = shapeGeometry(el)
  const g = simplifyDrawn(
    drawnGeometry({
      id: el.id,
      kind: el.strokeKind,
      params: el.strokeParams,
      width: el.strokeWidth,
      d: scalePath(geometry.line ?? geometry.d, el.width / 100, el.height / 100),
      dash: el.strokeStyle,
      compound: el.strokeCompound,
      rotation: el.rotation,
      flipH: el.flipH,
      flipV: el.flipV,
      passes: el.strokePasses,
    }),
    FREEFORM_POINTS,
  )
  return grown(
    el,
    g.layers.map((l) => ({ tone: l.tone, alpha: l.alpha, pieces: l.pieces })),
    g.opacity,
  )
}

/**
 * A shape's hand-drawn fill (editors/design-formatting.md, Hand-drawn fills): its pieces as a
 * freeform in the fill colour, flipped as the shape is; none under a picture or pattern fill.
 */
export function sketchFillFreeform(el: ShapeElement): { freeform: Freeform; color: string } | null {
  if (!el.fillSketch || el.fillImage || el.fillPattern) return null
  const s = shapeSketch(el, shapeGeometry(el))
  if (!s) return null
  // every stroke and dot stays, though a dense fill may stay over the budget
  const g = simplifyDrawn(s.geometry, FREEFORM_POINTS, true)
  const f = grown(
    el,
    g.layers.map((l) => ({ tone: l.tone, alpha: l.alpha, pieces: l.pieces })),
    g.opacity,
  )
  return f && { freeform: f, color: s.color }
}

/** the box grown evenly round the element's to hold every point */
function grown(
  el: { x: number; y: number; width: number; height: number },
  layers: FreeformLayer[],
  opacity: number,
): Freeform | null {
  let pad = 0
  let any = false
  for (const piece of layers.flatMap((l) => l.pieces))
    for (const ring of piece)
      for (let i = 0; i < ring.length; i += 2) {
        any = true
        pad = Math.max(pad, -ring[i]!, ring[i]! - el.width, -ring[i + 1]!, ring[i + 1]! - el.height)
      }
  if (!any) return null
  pad = Math.ceil(pad + 1)
  return {
    x: el.x - pad,
    y: el.y - pad,
    width: el.width + 2 * pad,
    height: el.height + 2 * pad,
    layers: layers
      .filter((l) => l.pieces.length || layers.length === 1)
      .map((l) => ({
        ...l,
        pieces: l.pieces.map((piece) => piece.map((ring) => ring.map((v) => v + pad))),
      })),
    opacity,
  }
}

/** PowerPoint's freeform of one layer: one `a:path` per piece, in the box's EMU */
export function freeformXml(f: Freeform, layer: FreeformLayer = f.layers[0]!): string {
  const w = Math.max(1, emu(f.width))
  const h = Math.max(1, emu(f.height))
  const pt = (x: number, y: number) => `<a:pt x="${emu(x)}" y="${emu(y)}"/>`
  const paths = layer.pieces
    .map((piece) => {
      let body = ''
      for (const ring of piece) {
        body += `<a:moveTo>${pt(ring[0]!, ring[1]!)}</a:moveTo>`
        for (let i = 2; i < ring.length; i += 2)
          body += `<a:lnTo>${pt(ring[i]!, ring[i + 1]!)}</a:lnTo>`
        body += '<a:close/>'
      }
      return `<a:path w="${w}" h="${h}">${body}</a:path>`
    })
    .join('')
  return (
    '<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/>' +
    `<a:pathLst>${paths}</a:pathLst></a:custGeom>`
  )
}

/** a plain line's end cap (connectors.ts › lineCapSvg) as filled rings */
function capRings(
  kind: LineCap,
  tip: number,
  y: number,
  dir: -1 | 1,
  s: number,
  sw: number,
): number[][][] {
  const cx = tip - (dir * s) / 2
  const back = cx - (dir * s) / 2
  /** a stroke from a to b, `sw` wide */
  const bar = (ax: number, ay: number, bx: number, by: number): number[] => {
    const l = Math.hypot(bx - ax, by - ay) || 1
    const nx = (-(by - ay) / l) * (sw / 2)
    const ny = ((bx - ax) / l) * (sw / 2)
    return [ax + nx, ay + ny, bx + nx, by + ny, bx - nx, by - ny, ax - nx, ay - ny]
  }
  switch (kind) {
    case 'arrow':
      return [[bar(back, y - s * 0.5, tip, y)], [bar(tip, y, back, y + s * 0.5)]]
    case 'triangle':
      return [[[back, y - s * 0.45, tip, y, back, y + s * 0.45]]]
    case 'circle': {
      const ring: number[] = []
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2
        ring.push(cx + Math.cos(a) * s * 0.4, y + Math.sin(a) * s * 0.4)
      }
      return [[ring]]
    }
    case 'square':
      return [
        [
          [
            cx - s * 0.4,
            y - s * 0.4,
            cx + s * 0.4,
            y - s * 0.4,
            cx + s * 0.4,
            y + s * 0.4,
            cx - s * 0.4,
            y + s * 0.4,
          ],
        ],
      ]
    case 'bar':
      return [[bar(cx, y - s * 0.5, cx, y + s * 0.5)]]
    default:
      return []
  }
}
