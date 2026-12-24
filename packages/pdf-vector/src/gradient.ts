// SPDX-License-Identifier: Apache-2.0
// PDF's axial and radial shadings as SVG gradients (docs/spec/svg-editor.md, Import of .ai and
// PDF).
import type { GradientSpec } from './content'
import { apply, compose, keepsCircles, matrixText, num, scaleOf, type Matrix } from './matrix'

/** The gradient's element; null when SVG has none like it. */
export const gradientTag = (id: string, gradient: GradientSpec, full: Matrix): string | null =>
  gradient.type === 'linear'
    ? linearGradient(id, gradient, full)
    : radialGradient(id, gradient, full)

/**
 * An axial shading in `full`'s target space. Its colours run across the axis, so a slanting
 * matrix turns the axis and the colour lines differently: the end moves along its colour line
 * to where the axis is square to it again, which is the same gradient.
 */
function linearGradient(id: string, { coords, stops, extend }: GradientSpec, full: Matrix): string {
  const [x0, y0, x1, y1] = coords as [number, number, number, number]
  const start = apply(full, x0, y0)
  const end = apply(full, x1, y1)
  const beside = apply(full, x0 - (y1 - y0), y0 + (x1 - x0))
  const [lx, ly] = [beside[0] - start[0], beside[1] - start[1]]
  const along = ((end[0] - start[0]) * lx + (end[1] - start[1]) * ly) / (lx * lx + ly * ly || 1)
  return (
    `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" ` +
    `x1="${num(start[0])}" y1="${num(start[1])}" ` +
    `x2="${num(end[0] - along * lx)}" y2="${num(end[1] - along * ly)}">` +
    `${stopTags(stops, extend)}</linearGradient>`
  )
}

/**
 * A radial shading blends from one circle to another; SVG's from a point inside its circle. The
 * circles of the shading run on to a point, the focus, and the stops start further out. Null
 * where they do not: equal radii, or circles that are not inside one another.
 */
function radialGradient(id: string, gradient: GradientSpec, full: Matrix): string | null {
  let [x0, y0, r0, x1, y1, r1] = gradient.coords as [number, number, number, number, number, number]
  let { stops } = gradient
  let [before, after] = gradient.extend
  if (r0 > r1) {
    ;[x0, y0, r0, x1, y1, r1] = [x1, y1, r1, x0, y0, r0]
    ;[before, after] = [after, before]
    stops = stops.map((s) => ({ ...s, offset: 1 - s.offset })).reverse()
  }
  if (!(r1 > r0) || r0 < 0 || Math.hypot(x1 - x0, y1 - y0) >= r1 - r0) return null
  const back = r0 / (r1 - r0)
  const focus: [number, number] = [x0 - back * (x1 - x0), y0 - back * (y1 - y0)]
  const first = r0 / r1
  stops = stops.map((s) => ({ ...s, offset: first + s.offset * (1 - first) }))
  // a circle that becomes an ellipse needs the transform; the points then stay in a space of
  // about the page's scale, so that rounding them does not move the gradient
  const scale = scaleOf(full)
  if (!(scale > 0)) return null
  const round = keepsCircles(full)
  const place = round ? full : ([scale, 0, 0, scale, 0, 0] as const)
  const [cx, cy] = apply(place, x1, y1)
  const [fx, fy] = apply(place, ...focus)
  const transform = round
    ? ''
    : ` gradientTransform="${matrixText(compose(full, [1 / scale, 0, 0, 1 / scale, 0, 0]), 1e6)}"`
  return (
    `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${num(cx)}" cy="${num(cy)}" ` +
    `r="${num(r1 * scale)}" fx="${num(fx)}" fy="${num(fy)}"${transform}>` +
    `${stopTags(stops, [before, after])}</radialGradient>`
  )
}

/** `extend`: past an end without it the shading paints nothing, where SVG goes on */
function stopTags(stops: GradientSpec['stops'], extend: readonly [boolean, boolean]): string {
  const tag = (s: GradientSpec['stops'][number], clear = '') =>
    `<stop offset="${num(s.offset)}" stop-color="${s.color}"${clear}/>`
  const clear = ' stop-opacity="0"'
  return (
    (extend[0] ? '' : tag(stops[0]!, clear)) +
    stops.map((s) => tag(s)).join('') +
    (extend[1] ? '' : tag(stops.at(-1)!, clear))
  )
}
