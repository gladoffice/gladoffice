// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { t } from '../../i18n/locale'
import type { ChartDisplay } from '@gladoffice/docx-engine'
import {
  seriesColor,
  maxNum,
  minNum,
  SVG_NS,
  type ChartGeom,
  PT_TO_PX,
  wrapChartText,
  chartTextStyle,
  fitChartText,
  formatDataLabel,
  formatAxisValue,
} from './chart'
import { axisScale, places, stepsUp, tickEnds } from './chart-scale'

/** axis lines: value axis at the plot edge, category axis on the zero line; `marks` are the places
 * of their tick marks, across and down */
export function drawAxisLines(
  svg: SVGElement,
  chart: ChartDisplay,
  geom: ChartGeom,
  zeroY: number,
  zeroX: number,
  marks: { x: number[]; y: number[] },
): void {
  const xLine = chart.xAxis && !chart.xAxis.deleted ? chart.xAxis.line : undefined
  const yLine = chart.yAxis && !chart.yAxis.deleted ? chart.yAxis.line : undefined
  const xEnds = xLine && tickEnds(chart.xAxis, 1)
  const yEnds = yLine && tickEnds(chart.yAxis, -1)
  const tick = (x1: number, y1: number, x2: number, y2: number, line: string) =>
    svgEl(svg, 'line', {
      x1: String(x1),
      y1: String(y1),
      x2: String(x2),
      y2: String(y2),
      class: 'doc-chart-tick',
      stroke: `#${line}`,
      'stroke-width': '1',
    })
  if (xEnds) for (const x of marks.x) tick(x, zeroY + xEnds[0], x, zeroY + xEnds[1], xLine)
  if (yEnds) for (const y of marks.y) tick(zeroX + yEnds[0], y, zeroX + yEnds[1], y, yLine)
  if (xLine) {
    svgEl(svg, 'line', {
      x1: String(geom.left),
      y1: String(zeroY),
      x2: String(geom.width - geom.right),
      y2: String(zeroY),
      stroke: `#${xLine}`,
      'stroke-width': '1',
    })
  }
  if (yLine) {
    svgEl(svg, 'line', {
      x1: String(zeroX),
      y1: String(geom.top),
      x2: String(zeroX),
      y2: String(geom.height - geom.bottom),
      stroke: `#${yLine}`,
      'stroke-width': '1',
    })
  }
}

/** c:dTable under the category axis: category header row, one row per series, keys in the row header */
export function drawDataTable(
  svg: SVGElement,
  chart: ChartDisplay,
  geom: ChartGeom,
  table: NonNullable<ChartDisplay['dataTable']>,
  fontPx: number,
  headW: number,
  textPx: (text: string, fontPx: number) => number,
): void {
  const cols = maxNum(
    chart.series.map((s) => s.values.length),
    Math.max(chart.categories.length, 1),
  )
  const rowH = fontPx * 1.6
  const style = chartTextStyle(table.font?.fontPt, table.font?.color)
  const x1 = geom.left
  const x0 = x1 - headW
  const xEnd = geom.width - geom.right
  const slotW = (xEnd - x1) / cols
  const yTop = geom.height - geom.bottom
  const yEnd = yTop + rowH * (chart.series.length + 1)
  const stroke = `#${table.line ?? '000000'}`
  const line = (xa: number, ya: number, xb: number, yb: number) =>
    svgEl(svg, 'line', {
      x1: String(xa),
      y1: String(ya),
      x2: String(xb),
      y2: String(yb),
      stroke,
      'stroke-width': '1',
    })
  if (table.outline) {
    // the empty corner cell above the row header has no border, like Word
    line(x1, yTop, xEnd, yTop)
    line(x0, yTop + rowH, x0, yEnd)
    line(x0, yEnd, xEnd, yEnd)
    line(xEnd, yTop, xEnd, yEnd)
  }
  if (table.horz) {
    for (let r = 1; r <= chart.series.length; r++) line(x0, yTop + rowH * r, xEnd, yTop + rowH * r)
  }
  if (table.vert) {
    for (let c = 0; c < cols; c++) line(x1 + slotW * c, yTop, x1 + slotW * c, yEnd)
  }
  const cell = (x: number, y: number, text: string, anchor: string) =>
    svgEl(
      svg,
      'text',
      {
        x: String(x),
        y: String(y + fontPx * 1.28),
        class: 'doc-chart-axis-label',
        'text-anchor': anchor,
        ...style,
      },
      text,
    )
  chart.categories.forEach((cat, c) => {
    if (c < cols) cell(x1 + slotW * c + slotW / 2, yTop, cat, 'middle')
  })
  const nameX = fontPx * (table.keys ? 1.14 : 0.35)
  chart.series.forEach((ser, s) => {
    const y = yTop + rowH * (s + 1)
    if (table.keys) {
      svgEl(svg, 'rect', {
        x: String(x0 + fontPx * 0.35),
        y: String(y + fontPx * 0.73),
        width: String(fontPx * 0.55),
        height: String(fontPx * 0.55),
        fill: seriesColor(chart, s),
      })
    }
    const name = ser.name ?? t('editorChartSeries', { num: s + 1 })
    cell(x0 + nameX, y, fitChartText(name, headW - nameX, fontPx, textPx), 'start')
    ser.values.forEach((v, c) => {
      if (v !== null && c < cols) cell(x1 + slotW * c + slotW / 2, y, String(v), 'middle')
    })
  })
}

export function svgEl(
  parent: Element,
  tag: string,
  attrs: Record<string, string>,
  text?: string,
): Element {
  const el = document.createElementNS(SVG_NS, tag)
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value)
  if (text !== undefined) el.textContent = text
  parent.appendChild(el)
  return el
}

/** per-category positive/negative stack sums plus the absolute total (percentStacked base) */
export function stackSums(
  chart: ChartDisplay,
  cols: number,
): { pos: number[]; neg: number[]; abs: number[] } {
  const pos = new Array<number>(cols).fill(0)
  const neg = new Array<number>(cols).fill(0)
  const abs = new Array<number>(cols).fill(0)
  for (const ser of chart.series) {
    ser.values.forEach((v, c) => {
      if (v === null || c >= cols) return
      if (v >= 0) pos[c] += v
      else neg[c] += v
      abs[c] += Math.abs(v)
    })
  }
  return { pos, neg, abs }
}

/** the value axis of the bar / line / area charts, `plotH` high */
function valueScale(chart: ChartDisplay, cols: number, plotH: number, labelPx: number) {
  const stacked =
    (chart.kind === 'bar' || chart.kind === 'area' || chart.kind === 'line') &&
    chart.grouping !== undefined
  const pct = stacked && chart.grouping === 'percentStacked'
  const sums = stacked ? stackSums(chart, cols) : null
  // percentStacked: each value becomes its share of the category's absolute total
  const norm = (value: number, c: number) =>
    pct ? (sums!.abs[c] > 0 ? (value / sums!.abs[c]) * 100 : 0) : value
  const values = stacked
    ? [...sums!.pos.map(norm), ...sums!.neg.map(norm)]
    : chart.series.flatMap((s) => s.values).filter((v): v is number => v !== null)
  const lo = stacked ? minNum(values, 0) : minNum(values, Infinity)
  const scale = axisScale(lo, maxNum(values, -Infinity), stepsUp(plotH, labelPx), pct)
  return { stacked, pct, norm, ...scale }
}

/** from the value labels to the plot, in em of the labels */
export const LABEL_GAP_EM = 0.91

/** the texts left of a plot `plotH` high */
export function yLabels(chart: ChartDisplay, plotH: number, labelPx: number): string[] {
  if (chart.kind === 'bar' && chart.horizontal) return chart.categories
  const { min, step, span, pct } = valueScale(chart, columnCount(chart), plotH, labelPx)
  const ends = [min, min + step, min + span - step, min + span]
  return ends.map((v) => formatAxisValue(v) + (pct ? '%' : ''))
}

const columnCount = (chart: ChartDisplay): number =>
  maxNum(
    chart.series.map((s) => s.values.length),
    Math.max(chart.categories.length, 1),
  )

/** width of a bar and its place in a slot of width 1, for `count` bars side by side */
export function barPlaces(
  chart: ChartDisplay,
  count: number,
): { width: number; at: (s: number) => number } {
  const gap = Math.max(0, chart.gapWidth ?? 150) / 100
  const step = 1 - Math.min(100, chart.overlap ?? 0) / 100
  const width = 1 / ((count - 1) * step + 1 + gap)
  return { width, at: (s) => width * (gap / 2 + s * step) }
}

/** bar / line / area charts share the same axes and scale */
export function drawAxes(svg: SVGElement, chart: ChartDisplay, geom: ChartGeom): void {
  const cols = columnCount(chart)
  const plotW = geom.width - geom.left - geom.right
  const plotH = geom.height - geom.top - geom.bottom
  const { stacked, pct, norm, min, step, span } = valueScale(chart, cols, plotH, geom.labelPx)
  const yOf = (v: number) => geom.top + plotH - ((v - min) / span) * plotH
  // an axis that does not start at zero has its foot at the bottom
  const zeroY = yOf(Math.max(min, 0))
  const edges = !!chart.midCat && chart.kind !== 'bar' && cols > 1
  const slotW = plotW / (edges ? cols - 1 : cols)
  const xAt = (c: number) => geom.left + slotW * (c + (edges ? 0 : 0.5))

  // horizontal gridlines with value labels; a parsed value axis without
  // c:majorGridlines draws none, like Word
  const grid = chart.yAxis?.gridLine
  const labelPx = geom.labelPx
  const yStyle = chartTextStyle(chart.yAxis?.fontPt, chart.yAxis?.color)
  const xStyle = chartTextStyle(chart.xAxis?.fontPt, chart.xAxis?.color)
  const steps = Math.max(1, Math.round(span / step))
  for (let i = 0; i <= steps; i++) {
    const v = min + step * i
    const y = yOf(v)
    if (!chart.yAxis || grid !== undefined) {
      svgEl(svg, 'line', {
        x1: String(geom.left),
        y1: String(y),
        x2: String(geom.width - geom.right),
        y2: String(y),
        class: 'doc-chart-grid',
        ...(grid ? { style: `stroke:#${grid}` } : {}),
      })
    }
    if (chart.yAxis?.deleted) continue
    svgEl(
      svg,
      'text',
      {
        x: String(geom.left - LABEL_GAP_EM * labelPx),
        y: String(y + labelPx * 0.3),
        class: 'doc-chart-axis-label',
        'text-anchor': 'end',
        ...yStyle,
      },
      formatAxisValue(v) + (pct ? '%' : ''),
    )
  }
  // those of very many categories would be one black band
  const every = Math.ceil(6 / slotW)
  drawAxisLines(svg, chart, geom, zeroY, geom.left, {
    x: places(geom.left, geom.left + plotW, edges ? cols : cols + 1).filter(
      (_, i) => i % every === 0,
    ),
    y: places(geom.top + plotH, geom.top, steps + 1),
  })

  // category labels
  chart.categories.forEach((cat, c) => {
    if (c >= cols || geom.noCatLabels || chart.xAxis?.deleted) return
    const lines = wrapChartText(cat, slotW - 4, labelPx)
    lines.slice(0, geom.labelLines).forEach((line, k) => {
      svgEl(
        svg,
        'text',
        {
          x: String(xAt(c)),
          y: String(
            geom.height - geom.bottom + Math.round(labelPx * 1.6) + k * Math.round(labelPx * 1.2),
          ),
          class: 'doc-chart-axis-label',
          'text-anchor': 'middle',
          ...xStyle,
        },
        line,
      )
    })
  })

  // c:showVal on bars: clustered labels sit above the bar, stacked ones in the segment
  const valueLabels = chart.dataLabels?.val ? chart.dataLabels : undefined
  const labelStyle = chartTextStyle(valueLabels?.fontPt, valueLabels?.color)
  const valueLabelPx = (valueLabels?.fontPt ?? 10) * PT_TO_PX
  const drawValueLabel = (cx: number, y: number, value: number) => {
    svgEl(
      svg,
      'text',
      {
        x: String(cx),
        y: String(y),
        class: 'doc-chart-axis-label',
        'text-anchor': 'middle',
        ...labelStyle,
      },
      formatDataLabel(value, valueLabels?.numFmt),
    )
  }

  if (chart.kind === 'bar' && stacked) {
    // one bar per category, series segments cumulated up (down for negatives)
    const posBase = new Array<number>(cols).fill(0)
    const negBase = new Array<number>(cols).fill(0)
    const bar = barPlaces(chart, 1)
    chart.series.forEach((ser, s) => {
      ser.values.forEach((value, c) => {
        if (value === null || c >= cols) return
        const v = norm(value, c)
        const from = v >= 0 ? posBase[c] : negBase[c]
        const to = from + v
        const y0 = yOf(from)
        const y1 = yOf(to)
        svgEl(svg, 'rect', {
          x: String(geom.left + slotW * (c + bar.at(0))),
          y: String(Math.min(y0, y1)),
          width: String(slotW * bar.width),
          height: String(Math.max(1, Math.abs(y0 - y1))),
          fill: seriesColor(chart, s),
        })
        if (valueLabels && Math.abs(y0 - y1) >= valueLabelPx) {
          drawValueLabel(
            geom.left + slotW * c + slotW / 2,
            (y0 + y1) / 2 + valueLabelPx * 0.35,
            value,
          )
        }
        if (v >= 0) posBase[c] = to
        else negBase[c] = to
      })
    })
  } else if (chart.kind === 'bar') {
    const bar = barPlaces(chart, chart.series.length)
    chart.series.forEach((ser, s) => {
      ser.values.forEach((value, c) => {
        if (value === null) return
        const x = geom.left + slotW * (c + bar.at(s))
        const y0 = zeroY
        const y1 = yOf(value)
        svgEl(svg, 'rect', {
          x: String(x),
          y: String(Math.min(y0, y1)),
          width: String(slotW * bar.width),
          height: String(Math.max(1, Math.abs(y0 - y1))),
          fill: seriesColor(chart, s),
        })
        if (valueLabels) {
          drawValueLabel(
            x + (slotW * bar.width) / 2,
            value >= 0 ? Math.min(y0, y1) - 3 : Math.max(y0, y1) + valueLabelPx,
            value,
          )
        }
      })
    })
  } else if (chart.kind === 'area' && stacked) {
    // stacked / 100% stacked area: each band fills between the running total
    // below it and its own cumulated top (empty cells count as 0, like Excel)
    const bases = new Array<number>(cols).fill(0)
    chart.series.forEach((ser, s) => {
      const tops = bases.map((b, c) => b + norm(ser.values[c] ?? 0, c))
      const upper = tops.map((v, c) => `${xAt(c)},${yOf(v)}`)
      const lower = bases.map((v, c) => `${xAt(c)},${yOf(v)}`).reverse()
      svgEl(svg, 'polygon', {
        points: [...upper, ...lower].join(' '),
        fill: seriesColor(chart, s),
      })
      tops.forEach((v, c) => (bases[c] = v))
    })
  } else {
    // line / area / other: one polyline per series through slot centers;
    // stacked lines climb on the running total of the series below
    const bases = new Array<number>(cols).fill(0)
    chart.series.forEach((ser, s) => {
      const points = ser.values
        .map((value, c) => {
          if (value === null || c >= cols) return null
          const v = stacked ? bases[c] + norm(value, c) : value
          if (stacked) bases[c] = v
          return `${xAt(c)},${yOf(v)}`
        })
        .filter((p): p is string => p !== null)
      if (points.length === 0) return
      if (chart.kind === 'area' && points.length > 1) {
        const first = points[0].split(',')[0]
        const last = points[points.length - 1].split(',')[0]
        svgEl(svg, 'polygon', {
          points: `${first},${zeroY} ${points.join(' ')} ${last},${zeroY}`,
          fill: seriesColor(chart, s),
        })
        return
      }
      svgEl(svg, 'polyline', {
        points: points.join(' '),
        fill: 'none',
        stroke: seriesColor(chart, s),
        'stroke-width': '2',
      })
      if (chart.markers) {
        for (const p of points) {
          const [x, y] = p.split(',')
          drawMarker(svg, Number(x), Number(y), s, seriesColor(chart, s))
        }
      }
    })
  }
}

/** c:marker/c:size default (5pt) in px */
const MARKER_PX = (5 * 96) / 72

/** Office's automatic marker symbol sequence by series index */
const MARKER_SHAPES = ['diamond', 'square', 'triangle', 'x', 'star', 'circle', 'plus', 'dash']

export function drawMarker(svg: Element, x: number, y: number, s: number, color: string): void {
  const h = MARKER_PX / 2
  const shape = MARKER_SHAPES[s % MARKER_SHAPES.length]
  const line = (x1: number, y1: number, x2: number, y2: number) =>
    svgEl(svg, 'line', {
      x1: String(x1),
      y1: String(y1),
      x2: String(x2),
      y2: String(y2),
      stroke: color,
      'stroke-width': '1.5',
    })
  if (shape === 'square') {
    svgEl(svg, 'rect', {
      x: String(x - h),
      y: String(y - h),
      width: String(MARKER_PX),
      height: String(MARKER_PX),
      fill: color,
    })
  } else if (shape === 'diamond') {
    svgEl(svg, 'polygon', {
      points: `${x},${y - h} ${x + h},${y} ${x},${y + h} ${x - h},${y}`,
      fill: color,
    })
  } else if (shape === 'triangle') {
    svgEl(svg, 'polygon', {
      points: `${x},${y - h} ${x + h},${y + h} ${x - h},${y + h}`,
      fill: color,
    })
  } else if (shape === 'circle') {
    svgEl(svg, 'circle', { cx: String(x), cy: String(y), r: String(h), fill: color })
  } else if (shape === 'dash') {
    svgEl(svg, 'rect', {
      x: String(x - h),
      y: String(y - 1.5),
      width: String(MARKER_PX),
      height: '3',
      fill: color,
    })
  } else {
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
