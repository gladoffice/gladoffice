// SPDX-License-Identifier: Apache-2.0
// Bars with a depth, as Word draws 3-D bar charts with right-angle axes
// (docs/spec/docs-word-fidelity.md, Charts, Depth)
import { lumHex, type ChartDisplay } from '@gladoffice/docx-engine'
import { barPlaces, svgEl } from './chart-axes'
import type { ChartGeom } from './chart'

export interface PlotDepth {
  /** the plot's front */
  geom: ChartGeom
  /** how far the back wall stands to the right of the front and above it */
  back: { x: number; y: number }
  /** a grid line on the back wall, from the edge of the front where it starts */
  grid: (x: number, y: number, length: number, style: Record<string, string>) => void
  bar: (x: number, y: number, w: number, h: number, fill: string) => void
}

/** the room and the drawing of the bars for `slots` categories; `sideways` bars run to the right */
export function plotDepth(
  svg: SVGElement,
  chart: ChartDisplay,
  flat: ChartGeom,
  slots: number,
  sideways: boolean,
): PlotDepth {
  const depth = chart.kind === 'bar' ? chart.depth : undefined
  const { x = 0, y = 0, gap = 0 } = depth ?? {}
  const part = barPlaces(chart, chart.grouping ? 1 : chart.series.length).width / slots
  const across = sideways
    ? (flat.height - flat.top - flat.bottom) / (1 + part * (1 + gap) * y)
    : (flat.width - flat.left - flat.right) / (1 + part * (1 + gap) * x)
  // a bar is as deep as it is wide, and stands in the middle of the floor
  const deep = across * part
  const back = { x: deep * (1 + gap) * x, y: deep * (1 + gap) * y }
  const geom = { ...flat, right: flat.right + back.x, top: flat.top + back.y }
  const line = (x1: number, y1: number, x2: number, y2: number, style: Record<string, string>) => {
    const at = { x1: String(x1), y1: String(y1), x2: String(x2), y2: String(y2) }
    svgEl(svg, 'line', { ...at, class: 'doc-chart-grid', ...style })
  }
  const face = (points: number[][], fill: string, light: number) => {
    const at = points.map((p) => p.join()).join(' ')
    svgEl(svg, 'polygon', { points: at, fill: `#${lumHex(fill.slice(1), light, 0)}` })
  }
  return {
    geom,
    back,
    grid(x0, y0, length, style) {
      const [bx, by] = [x0 + back.x, y0 - back.y]
      if (depth) line(x0, y0, bx, by, style)
      if (sideways) line(bx, by - length, bx, by, style)
      else line(bx, by, bx + length, by, style)
    },
    bar(left, top, w, h, fill) {
      const x0 = left + (deep * gap * x) / 2
      const y0 = top - (deep * gap * y) / 2
      const rect = { x: String(x0), y: String(y0), width: String(w), height: String(h) }
      svgEl(svg, 'rect', { ...rect, fill })
      if (!depth) return
      const [dx, dy] = [deep * x, deep * y]
      const right = x0 + w
      const over = [
        [x0, y0],
        [x0 + dx, y0 - dy],
        [right + dx, y0 - dy],
        [right, y0],
      ]
      const beside = [
        [right, y0],
        [right + dx, y0 - dy],
        [right + dx, y0 + h - dy],
        [right, y0 + h],
      ]
      face(over, fill, 0.75)
      face(beside, fill, 0.6)
    },
  }
}
