// SPDX-License-Identifier: Apache-2.0
// Shape layers in PSD (docs/spec/image-editor.md, Layer model › Shape layers): ours written as
// Photoshop's vector shape layers (a solid vector fill, a vector stroke, the vector mask's Bézier
// paths and, for a rectangle, rounded rectangle or ellipse, the live shape's origination), and
// Photoshop's read back as ours. The drawn pixels go with them, so every reader shows them.
import type { BezierPath, Color, KeyDescriptorItem, Layer as PsdLayer } from 'ag-psd'
import type { LayerData } from '../codec'
import {
  closedShape,
  drawShape,
  shapePaths,
  type ShapeGeometry,
  type ShapeSource,
} from '../shape/model'
import type { Anchor, PenPath } from '../tools/pen/path'
import type { Box, Point } from '../transform'
import { fromColor, px, toColor } from './psd-effects'

/** a PSD colour as '#rrggbb', or null when it is not RGB */
const hex = (c: Color | undefined): string | null => fromColor(c, '') || null

/** Photoshop's live shape types (`keyOriginType`) */
const ORIGIN = { rect: 1, rounded: 2, ellipse: 5 } as const

/** the vector shape layer's fields for ag-psd */
export function shapeToPsd(src: ShapeSource): Partial<PsdLayer> {
  const g = src.geometry
  const paths: BezierPath[] = shapePaths(g).map((p) => ({
    open: !p.closed,
    fillRule: 'non-zero',
    knots: p.anchors.map((a) => {
      const [ix, iy] = a.in ?? [a.x, a.y]
      const [ox, oy] = a.out ?? [a.x, a.y]
      return { linked: a.smooth, points: [ix, iy, a.x, a.y, ox, oy] }
    }),
  }))
  const out: Partial<PsdLayer> = {
    vectorFill: { type: 'color', color: toColor(src.fill ?? src.stroke?.color ?? '#000000') },
    vectorStroke: {
      strokeEnabled: !!src.stroke,
      fillEnabled: !!src.fill,
      lineWidth: px(src.stroke?.width ?? 1),
      lineAlignment: closedShape(g) ? (src.stroke?.align ?? 'inside') : 'center',
      // what we draw: round unless the stroke says otherwise
      lineCapType: src.stroke?.cap ?? 'round',
      lineJoinType: src.stroke?.join ?? 'round',
      lineDashSet: (src.stroke?.dash ?? []).map((value) => ({ units: 'None' as const, value })),
      opacity: 1,
      content: { type: 'color', color: toColor(src.stroke?.color ?? '#000000') },
    },
    vectorMask: { paths },
  }
  if (g.kind === 'rect' || g.kind === 'rounded' || g.kind === 'ellipse') {
    const [left, top, right, bottom] = g.box
    const r = px(g.kind === 'rounded' ? g.radius : 0)
    const item: KeyDescriptorItem = {
      keyOriginType: ORIGIN[g.kind],
      keyOriginResolution: 72,
      keyOriginShapeBoundingBox: {
        top: px(top),
        left: px(left),
        bottom: px(bottom),
        right: px(right),
      },
      keyOriginBoxCorners: [
        { x: left, y: top },
        { x: right, y: top },
        { x: right, y: bottom },
        { x: left, y: bottom },
      ],
      transform: [1, 0, 0, 1, 0, 0],
    }
    if (g.kind === 'rounded')
      item.keyOriginRRectRadii = { topRight: r, topLeft: r, bottomLeft: r, bottomRight: r }
    out.vectorOrigination = { keyDescriptorList: [item] }
  }
  return out
}

/** a value read from the file, to a thousandth of a pixel (PSD stores paths in fixed point) */
const round = (v: number) => Math.round(v * 1000) / 1000

/** Photoshop's live rectangle, rounded rectangle (equal radii) or ellipse, untransformed */
function liveShape(item: KeyDescriptorItem | undefined): ShapeGeometry | null {
  const b = item?.keyOriginShapeBoundingBox
  const t = item?.transform
  if (
    !b ||
    (t && (t[0] !== 1 || t[1] !== 0 || t[2] !== 0 || t[3] !== 1 || t[4] !== 0 || t[5] !== 0))
  )
    return null
  const box: Box = [
    round(b.left.value),
    round(b.top.value),
    round(b.right.value),
    round(b.bottom.value),
  ]
  if (item!.keyOriginType === ORIGIN.rect) return { kind: 'rect', box }
  if (item!.keyOriginType === ORIGIN.ellipse) return { kind: 'ellipse', box }
  const radii = item!.keyOriginRRectRadii
  if (item!.keyOriginType !== ORIGIN.rounded || !radii) return null
  const r = radii.topLeft.value
  return [radii.topRight, radii.bottomLeft, radii.bottomRight].every((v) => v.value === r)
    ? { kind: 'rounded', box, radius: round(r) }
    : null
}

/** a PSD's Bézier paths as ours */
function pathOf(paths: readonly BezierPath[]): ShapeGeometry {
  const point = (x: number, y: number): Point => [round(x), round(y)]
  return {
    kind: 'path',
    paths: paths.map((p): PenPath => ({
      closed: !p.open,
      anchors: p.knots.map(({ linked, points: [ix, iy, x, y, ox, oy] }): Anchor => {
        const at = point(x!, y!)
        const inn = point(ix!, iy!)
        const out = point(ox!, oy!)
        const same = (q: Point) => q[0] === at[0] && q[1] === at[1]
        return {
          x: at[0],
          y: at[1],
          in: same(inn) ? null : inn,
          out: same(out) ? null : out,
          smooth: linked,
        }
      }),
    })),
  }
}

/**
 * Makes `data` a shape layer when the PSD layer is a vector shape layer we can draw (a solid
 * fill or stroke, a plain vector mask); its pixels are the file's, or drawn when it has none.
 */
export function shapeFromPsd(
  layer: PsdLayer,
  data: LayerData,
  width: number,
  height: number,
): void {
  const mask = layer.vectorMask
  const stroke = layer.vectorStroke
  if (
    !mask?.paths.length ||
    mask.invert ||
    mask.fillStartsWithAllPixels ||
    (!layer.vectorFill && !stroke)
  )
    return
  const fillColor = layer.vectorFill?.type === 'color' ? hex(layer.vectorFill.color) : null
  const strokeColor = stroke?.content?.type === 'color' ? hex(stroke.content.color) : null
  const fill = stroke?.fillEnabled === false ? null : fillColor
  const lined = stroke?.strokeEnabled ? strokeColor : null
  // a gradient or pattern we do not draw: the layer stays pixels
  if ((stroke?.fillEnabled !== false && !fillColor) || (stroke?.strokeEnabled && !strokeColor))
    return
  const live =
    mask.paths.length === 1 ? liveShape(layer.vectorOrigination?.keyDescriptorList[0]) : null
  const geometry = live ?? pathOf(mask.paths)
  // Photoshop's Align on a closed shape; inside, the default, is not written (an open path's is centred)
  const align = stroke?.lineAlignment
  const aligned = closedShape(geometry) && (align === 'center' || align === 'outside')
  // caps, corners and dashes as the file says; round and solid are not written
  const cap = stroke?.lineCapType
  const join = stroke?.lineJoinType
  const dash = (stroke?.lineDashSet ?? []).map((v) => v.value)
  data.shape = {
    geometry,
    fill,
    stroke: lined
      ? {
          color: lined,
          width: round(stroke?.lineWidth?.value ?? 1),
          ...(aligned ? { align } : {}),
          ...(cap && cap !== 'round' ? { cap } : {}),
          ...(join && join !== 'round' ? { join } : {}),
          ...(dash.some((v) => v > 0) ? { dash } : {}),
        }
      : null,
  }
  if (!data.pixels.width) data.pixels = drawShape(data.shape, width, height)
}
