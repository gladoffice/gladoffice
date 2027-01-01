// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { t } from '../../i18n/locale'
import type { ChartDisplay, ChartSeries } from '@gladoffice/docx-engine'
import {
  allSeries,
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
import { plotDepth } from './chart-depth'
import { cutToPlot, drawMarker, drawSeriesLine } from './chart-lines'
import { axisScale, places, stepsUp, tickEnds, type AxisScale } from './chart-scale'

/** axis lines: value axis at the plot edge, category axis on the zero line; `marks` are the places
 * of their tick marks, across and down */
export function drawAxisLines(
  svg: SVGElement,
  chart: ChartDisplay,
  geom: ChartGeom,
  zeroY: number,
  zeroX: number,
  marks: { x: number[]; y: number[] },
  /** the side of the value axis that is away from the plot */
  out: 1 | -1 = -1,
): void {
  const xLine = chart.xAxis && !chart.xAxis.deleted ? chart.xAxis.line : undefined
  const yLine = chart.yAxis && !chart.yAxis.deleted ? chart.yAxis.line : undefined
  const xEnds = xLine && tickEnds(chart.xAxis, 1)
  const yEnds = yLine && tickEnds(chart.yAxis, out)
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
  const cols = columnCount(chart)
  const rowH = fontPx * 1.6
  const style = chartTextStyle(table.font?.fontPt, table.font?.color)
  const x1 = geom.left
  const x0 = x1 - headW
  const xEnd = geom.width - geom.right
  const slotW = (xEnd - x1) / cols
  const yTop = geom.height - geom.bottom
  const series = allSeries(chart)
  const yEnd = yTop + rowH * (series.length + 1)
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
    for (let r = 1; r <= series.length; r++) line(x0, yTop + rowH * r, xEnd, yTop + rowH * r)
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
  series.forEach((ser, s) => {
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

const numbers = (series: ChartSeries[]): number[] =>
  series.flatMap((s) => s.values).filter((v): v is number => v !== null)

/** whether the chart has series on a value axis at the right */
export const hasRightAxis = (chart: ChartDisplay): boolean =>
  !!chart.rightAxis && allSeries(chart).some((s) => s.right)

/** the left or the right value axis of the bar / line / area charts, `plotH` high */
function valueScale(
  chart: ChartDisplay,
  cols: number,
  plotH: number,
  labelPx: number,
  right = false,
) {
  const first = !!chart.series[0]?.right === right
  const stacked =
    (chart.kind === 'bar' || chart.kind === 'area' || chart.kind === 'line') &&
    chart.grouping !== undefined
  const pct = stacked && chart.grouping === 'percentStacked'
  const sums = stacked ? stackSums(chart, cols) : null
  // percentStacked: each value becomes its share of the category's absolute total
  const norm = (value: number, c: number) =>
    pct ? (sums!.abs[c] > 0 ? (value / sums!.abs[c]) * 100 : 0) : value
  const own = stacked ? [...sums!.pos.map(norm), ...sums!.neg.map(norm)] : numbers(chart.series)
  const lines = numbers((chart.lines ?? []).filter((s) => !!s.right === right))
  const values = first ? own.concat(lines) : lines
  const lo = stacked && first ? minNum(values, 0) : minNum(values, Infinity)
  const most = stepsUp(plotH, labelPx)
  const hi = maxNum(values, -Infinity)
  const axis = right ? chart.rightAxis : chart.yAxis
  const scale = axisScale(lo, hi, most, axis, pct && first, chart.depth && 0)
  const labels = scale.marks.map((v) => formatAxisValue(v) + (pct && first ? '%' : ''))
  return { stacked, norm, axis, labels, ...scale }
}

/** from the value labels to the plot, in em of the labels */
export const LABEL_GAP_EM = 0.91

/** the texts left or right of a plot `plotH` high */
export function yLabels(
  chart: ChartDisplay,
  plotH: number,
  labelPx: number,
  right = false,
): string[] {
  if (chart.kind === 'bar' && chart.horizontal) return chart.categories
  return valueScale(chart, columnCount(chart), plotH, labelPx, right).labels
}

const columnCount = (chart: ChartDisplay): number =>
  maxNum(
    allSeries(chart).map((s) => s.values.length),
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
export function drawAxes(svg: SVGElement, chart: ChartDisplay, flat: ChartGeom): void {
  const cols = columnCount(chart)
  const { geom, back, grid: drawGrid, bar: drawBar } = plotDepth(svg, chart, flat, cols, false)
  const plotW = geom.width - geom.left - geom.right
  const plotH = geom.height - geom.top - geom.bottom
  const left = valueScale(chart, cols, plotH, geom.labelPx)
  const right = hasRightAxis(chart) ? valueScale(chart, cols, plotH, geom.labelPx, true) : undefined
  const placeOn = (scale: typeof left) => (v: number) => geom.top + plotH * (1 - scale.at(v))
  const first = (chart.series[0]?.right && right) || left
  const { stacked, norm } = first
  const yOf = placeOn(first)
  const zeroY = yOf(first.zero)
  const edges = !!chart.midCat && chart.kind !== 'bar' && cols > 1
  const slotW = plotW / (edges ? cols - 1 : cols)
  const xAt = (c: number) => geom.left + slotW * (c + (edges ? 0 : 0.5))
  const drawLine = (
    ser: ChartSeries,
    s: number,
    scale: AxisScale,
    markers: boolean,
    valueOf = (value: number, _c: number) => value,
  ) => {
    const points = ser.values.slice(0, cols).flatMap((value, c) => {
      if (value === null) return []
      const v = valueOf(value, c)
      return [{ at: [xAt(c), geom.top + plotH * (1 - scale.beyond(v))], on: scale.has(v) }]
    })
    const color = seriesColor(chart, s)
    const plot = points.every(({ on }) => on) ? svg : cutToPlot(svg, geom)
    const line = points.map(({ at }) => at)
    drawSeriesLine(plot, ser, line, color)
    if (!markers) return
    for (const { at, on } of points) if (on) drawMarker(svg, ser, s, at[0], at[1], color)
  }

  // horizontal gridlines with value labels; a parsed value axis without
  // c:majorGridlines draws none, like Word
  const grid = chart.yAxis?.gridLine
  const labelPx = geom.labelPx
  const xStyle = chartTextStyle(chart.xAxis?.fontPt, chart.xAxis?.color)
  if (!chart.yAxis || grid !== undefined)
    for (const v of left.marks)
      drawGrid(geom.left, placeOn(left)(v), plotW, grid ? { style: `stroke:#${grid}` } : {})
  for (const scale of right ? [left, right] : [left]) {
    if (scale.axis?.deleted) continue
    const gap = LABEL_GAP_EM * labelPx
    scale.marks.forEach((v, i) =>
      svgEl(
        svg,
        'text',
        {
          x: String(scale === left ? geom.left - gap : geom.left + plotW + gap),
          y: String(placeOn(scale)(v) + labelPx * 0.3),
          class: 'doc-chart-axis-label',
          'text-anchor': scale === left ? 'end' : 'start',
          ...chartTextStyle(scale.axis?.fontPt, scale.axis?.color),
        },
        scale.labels[i],
      ),
    )
  }
  // those of very many categories would be one black band
  const every = Math.ceil(6 / slotW)
  drawAxisLines(svg, chart, geom, placeOn(left)(left.zero), geom.left, {
    x: places(geom.left, geom.left + plotW, edges ? cols : cols + 1).filter(
      (_, i) => i % every === 0,
    ),
    y: left.marks.map(placeOn(left)),
  })
  if (right) {
    const beside = { ...chart, xAxis: undefined, yAxis: chart.rightAxis }
    const marks = { x: [], y: right.marks.map(placeOn(right)) }
    drawAxisLines(svg, beside, geom, 0, geom.left + plotW, marks, 1)
  }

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
        const x = geom.left + slotW * (c + bar.at(0))
        const high = Math.max(1, Math.abs(y0 - y1))
        drawBar(x, Math.min(y0, y1), slotW * bar.width, high, seriesColor(chart, s))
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
        const high = Math.max(1, Math.abs(y0 - y1))
        drawBar(x, Math.min(y0, y1), slotW * bar.width, high, seriesColor(chart, s))
        if (valueLabels) {
          // above the middle of a bar with a depth
          drawValueLabel(
            x + (slotW * bar.width + back.x) / 2,
            value >= 0 ? Math.min(y0, y1) - 3 - back.y / 2 : Math.max(y0, y1) + valueLabelPx,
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
        .slice(0, cols)
        .flatMap((value, c) => (value === null ? [] : [[xAt(c), yOf(value)]]))
      if (chart.kind === 'area' && points.length > 1) {
        const [from, to] = [points[0][0], points[points.length - 1][0]]
        const outline = [[from, zeroY], ...points, [to, zeroY]]
        svgEl(svg, 'polygon', { points: outline.join(' '), fill: seriesColor(chart, s) })
        return
      }
      drawLine(ser, s, first, !!chart.markers, (value, c) =>
        stacked ? (bases[c] += norm(value, c)) : value,
      )
    })
  }

  chart.lines?.forEach((ser, i) =>
    drawLine(ser, chart.series.length + i, (ser.right && right) || left, true),
  )
}
