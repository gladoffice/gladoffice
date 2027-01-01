// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The lines and markers of a chart's series (docs/spec/docs-word-fidelity.md, Charts, Lines)
import type { ChartSeries } from '@gladoffice/docx-engine'
import { PT_TO_PX, type ChartGeom } from './chart'
import { svgEl } from './chart-axes'

const at = ([x, y]: number[]): string => `${x},${y}`

/** bows that pass each point in the direction from the one before it to the one after it */
function smoothPath(points: number[][]): string {
  const beyond = ([x, y]: number[], [nx, ny]: number[]) => [2 * x - nx, 2 * y - ny]
  const last = points.length - 1
  const p = [
    beyond(points[0], points[Math.min(1, last)]),
    ...points,
    beyond(points[last], points[Math.max(last - 1, 0)]),
  ]
  const bow = ([x, y]: number[], from: number[], to: number[]) =>
    at([x + (to[0] - from[0]) / 6, y + (to[1] - from[1]) / 6])
  return points
    .slice(1)
    .reduce(
      (d, to, i) => `${d} C ${bow(p[i + 1], p[i], to)} ${bow(to, p[i + 3], p[i + 1])} ${at(to)}`,
      `M ${at(points[0])}`,
    )
}

/** where a line is drawn whose points do not all stand on the axes: it ends at the plot's edge */
export function cutToPlot(svg: Element, geom: ChartGeom): Element {
  const width = geom.width - geom.left - geom.right
  const height = geom.height - geom.top - geom.bottom
  return svgEl(svg, 'svg', {
    x: String(geom.left),
    y: String(geom.top),
    width: String(width),
    height: String(height),
    viewBox: `${geom.left} ${geom.top} ${width} ${height}`,
    overflow: 'hidden',
  })
}

/** the line of a series through `points`, `closed` for a radar chart */
export function drawSeriesLine(
  svg: Element,
  ser: ChartSeries | undefined,
  points: number[][],
  color: string,
  closed = false,
): void {
  const width = ser?.linePt ?? 2.25
  if (!points.length || !width) return
  const look = {
    fill: 'none',
    stroke: color,
    'stroke-width': String(width * PT_TO_PX),
    'stroke-linejoin': 'round',
  }
  if (ser?.smooth && !closed) svgEl(svg, 'path', { d: smoothPath(points), ...look })
  else svgEl(svg, closed ? 'polygon' : 'polyline', { points: points.map(at).join(' '), ...look })
}

/** Office's automatic marker symbol sequence by series index */
const MARKER_SHAPES = ['diamond', 'square', 'triangle', 'x', 'star', 'circle', 'plus', 'dash']

/** the marker of series `s` at a point; none when the file says so */
export function drawMarker(
  svg: Element,
  ser: ChartSeries | undefined,
  s: number,
  x: number,
  y: number,
  color: string,
): void {
  const own = ser?.symbol
  if (own === 'none') return
  const size = (ser?.symbolPt ?? 5) * PT_TO_PX
  const h = size / 2
  const shape = own && MARKER_SHAPES.includes(own) ? own : MARKER_SHAPES[s % MARKER_SHAPES.length]
  const fill = { fill: color, stroke: color, 'stroke-width': '1' }
  const line = (x1: number, y1: number, x2: number, y2: number) =>
    svgEl(svg, 'line', {
      x1: String(x1),
      y1: String(y1),
      x2: String(x2),
      y2: String(y2),
      stroke: color,
      'stroke-width': '1',
    })
  const rect = (height: number) =>
    svgEl(svg, 'rect', {
      x: String(x - h),
      y: String(y - height / 2),
      width: String(size),
      height: String(height),
      ...fill,
    })
  const polygon = (points: number[][]) =>
    svgEl(svg, 'polygon', { points: points.map(at).join(' '), ...fill })
  if (shape === 'square') rect(size)
  else if (shape === 'dash') rect(2)
  else if (shape === 'diamond')
    polygon([
      [x, y - h],
      [x + h, y],
      [x, y + h],
      [x - h, y],
    ])
  else if (shape === 'triangle')
    polygon([
      [x, y - h],
      [x + h, y + h],
      [x - h, y + h],
    ])
  else if (shape === 'circle')
    svgEl(svg, 'circle', { cx: String(x), cy: String(y), r: String(h), ...fill })
  else {
    if (shape !== 'plus') {
      line(x - h, y - h, x + h, y + h)
      line(x - h, y + h, x + h, y - h)
    }
    if (shape !== 'x') {
      line(x - h, y, x + h, y)
      line(x, y - h, x, y + h)
    }
  }
}
