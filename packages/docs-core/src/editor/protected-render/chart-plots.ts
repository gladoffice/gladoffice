// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { lumHex, type ChartDisplay } from '@gladoffice/docx-engine'
import {
  seriesColor,
  pointColor,
  maxNum,
  minNum,
  niceStep,
  type ChartGeom,
  PT_TO_PX,
  chartTextPx,
  chartTextStyle,
  formatAxisValue,
} from './chart'
import { barPlaces, drawAxisLines, drawMarker, LABEL_GAP_EM, svgEl, stackSums } from './chart-axes'
import { plotDepth } from './chart-depth'
import { axisScale, places, stepsAcross, stepsUp } from './chart-scale'

/** radar: one spoke per category, polygon rings at the value steps, series as closed outlines (filled: opaque) */
export function drawRadar(svg: SVGElement, chart: ChartDisplay, geom: ChartGeom): void {
  const cols = maxNum(
    chart.series.map((s) => s.values.length),
    Math.max(chart.categories.length, 1),
  )
  const values = chart.series.flatMap((s) => s.values).filter((v): v is number => v !== null)
  const rawMax = maxNum(values, 0)
  const rawMin = minNum(values, 0)
  const step = niceStep((rawMax - rawMin) / 5 || 1)
  const min = Math.floor(rawMin / step) * step
  let max = Math.ceil(rawMax / step) * step || step
  if (rawMax > 0 && max <= rawMax + 1e-9) max += step
  const span = max - min || 1
  const availW = geom.width - (geom.sideLeft ?? 0) - (geom.sideRight ?? 0)
  const plotH = geom.height - geom.top - geom.bottom
  const cx = (geom.sideLeft ?? 0) + availW / 2
  const cy = geom.top + plotH / 2
  // category labels sit outside the outer ring
  const r = Math.max(10, Math.min(availW, plotH) / 2 - 24)
  const angleOf = (c: number) => -Math.PI / 2 + (Math.PI * 2 * c) / cols
  const rOf = (v: number) => (r * (v - min)) / span
  const pt = (c: number, v: number) => {
    const rr = rOf(v)
    return `${cx + rr * Math.cos(angleOf(c))},${cy + rr * Math.sin(angleOf(c))}`
  }

  const steps = Math.max(1, Math.round(span / step))
  for (let i = 1; i <= steps; i++) {
    const v = min + step * i
    const ring = Array.from({ length: cols }, (_, c) => pt(c, v)).join(' ')
    svgEl(svg, 'polygon', { points: ring, fill: 'none', class: 'doc-chart-grid' })
  }
  for (let c = 0; c < cols; c++) {
    const [x, y] = pt(c, max).split(',')
    svgEl(svg, 'line', { x1: String(cx), y1: String(cy), x2: x, y2: y, class: 'doc-chart-grid' })
  }
  if (!chart.yAxis?.deleted) {
    for (let i = 0; i <= steps; i++) {
      const v = min + step * i
      svgEl(
        svg,
        'text',
        {
          x: String(cx - 4),
          y: String(cy - rOf(v) + 3),
          class: 'doc-chart-axis-label',
          'text-anchor': 'end',
        },
        formatAxisValue(v),
      )
    }
  }
  if (!chart.xAxis?.deleted) {
    chart.categories.forEach((cat, c) => {
      if (c >= cols) return
      const a = angleOf(c)
      const cos = Math.cos(a)
      const sin = Math.sin(a)
      svgEl(
        svg,
        'text',
        {
          x: String(cx + (r + 6) * cos),
          y: String(cy + (r + 6) * sin + (sin > 0.1 ? 10 : sin < -0.1 ? -2 : 3)),
          class: 'doc-chart-axis-label',
          'text-anchor': cos > 0.1 ? 'start' : cos < -0.1 ? 'end' : 'middle',
        },
        cat,
      )
    })
  }

  chart.series.forEach((ser, s) => {
    const vertices = Array.from({ length: cols }, (_, c) => {
      const v = ser.values[c]
      return v === null || v === undefined ? null : pt(c, v)
    })
    const points = vertices.filter((p): p is string => p !== null)
    if (points.length === 0) return
    const color = seriesColor(chart, s)
    if (chart.radarStyle === 'filled') {
      // a gap pulls the filled outline to the center instead of skipping the spoke
      svgEl(svg, 'polygon', {
        points: vertices.map((p) => p ?? `${cx},${cy}`).join(' '),
        fill: color,
        stroke: color,
        'stroke-width': '1',
      })
    } else if (points.length === cols) {
      svgEl(svg, 'polygon', {
        points: points.join(' '),
        fill: 'none',
        stroke: color,
        'stroke-width': '2',
      })
    } else {
      // gaps break the outline (dispBlanksAs gap); runs wrap around the last spoke
      const runs: string[][] = []
      const start = vertices.findIndex((p) => p === null)
      let run: string[] = []
      for (let i = 1; i <= cols; i++) {
        const p = vertices[(start + i) % cols]
        if (p === null) {
          if (run.length > 1) runs.push(run)
          run = []
        } else run.push(p)
      }
      if (run.length > 1) runs.push(run)
      for (const r of runs) {
        svgEl(svg, 'polyline', {
          points: r.join(' '),
          fill: 'none',
          stroke: color,
          'stroke-width': '2',
        })
      }
    }
    if (chart.markers) {
      for (const p of points) {
        const [x, y] = p.split(',')
        drawMarker(svg, Number(x), Number(y), s, color)
      }
    }
  })
}

/** scatter / bubble: numeric x-y plot; bubble radius scales by point size (area-true) */
export function drawScatter(svg: SVGElement, chart: ChartDisplay, geom: ChartGeom): void {
  interface Pt {
    x: number
    y: number
    size: number | null
    c: number
  }
  const pts: Pt[][] = chart.series.map((ser) =>
    ser.values
      .map((y, c) => {
        // no xVal cache at all → 1-based index axis; a null inside the cache is a gap
        const x = ser.xValues ? (ser.xValues[c] ?? null) : c + 1
        return y === null || x === null ? null : { x, y, size: ser.sizes?.[c] ?? null, c }
      })
      .filter((p): p is Pt => p !== null),
  )
  const all = pts.flat()
  if (all.length === 0) return
  const plotW = geom.width - geom.left - geom.right
  const plotH = geom.height - geom.top - geom.bottom
  const xs = all.map((p) => p.x)
  const ys = all.map((p) => p.y)
  const right = maxNum(xs, -Infinity)
  const across = stepsAcross(plotW, geom.labelPx, right)
  const ax = axisScale(minNum(xs, Infinity), right, across, chart.xAxis)
  const up = stepsUp(plotH, geom.labelPx)
  const ay = axisScale(minNum(ys, Infinity), maxNum(ys, -Infinity), up, chart.yAxis)
  const xOf = (v: number) => geom.left + ax.at(v) * plotW
  const yOf = (v: number) => geom.top + (1 - ay.at(v)) * plotH

  // horizontal gridlines with value labels, like the category charts
  for (const v of ay.marks) {
    const y = yOf(v)
    svgEl(svg, 'line', {
      x1: String(geom.left),
      y1: String(y),
      x2: String(geom.width - geom.right),
      y2: String(y),
      class: 'doc-chart-grid',
    })
    if (chart.yAxis?.deleted) continue
    svgEl(
      svg,
      'text',
      {
        x: String(geom.left - LABEL_GAP_EM * geom.labelPx),
        y: String(y + geom.labelPx * 0.3),
        class: 'doc-chart-axis-label',
        'text-anchor': 'end',
        ...chartTextStyle(chart.yAxis?.fontPt, chart.yAxis?.color),
      },
      formatAxisValue(v),
    )
  }
  const marks = { x: ax.marks.map(xOf), y: ay.marks.map(yOf) }
  drawAxisLines(svg, chart, geom, yOf(ay.zero), xOf(ax.zero), marks)

  // x labels: date/text categories sit under their own data points (Word puts
  // the cached texts along the axis); numeric x gets plain scale ticks
  const catNumeric =
    chart.categories.length === 0 ||
    chart.categories.every((c) => c === '' || Number.isFinite(Number(c)))
  const labelY = String(geom.height - geom.bottom + geom.labelPx * 1.6)
  const xStyle = chartTextStyle(chart.xAxis?.fontPt, chart.xAxis?.color)
  if (chart.xAxis?.deleted || geom.noCatLabels) {
    // no labels
  } else if (catNumeric) {
    for (const v of ax.marks) {
      svgEl(
        svg,
        'text',
        {
          x: String(xOf(v)),
          y: labelY,
          class: 'doc-chart-axis-label',
          'text-anchor': 'middle',
          ...xStyle,
        },
        formatAxisValue(v),
      )
    }
  } else {
    const anchor = pts[0] ?? []
    let lastEnd = -Infinity
    chart.categories.forEach((cat, c) => {
      const p = anchor.find((pt) => pt.c === c)
      if (!p) return
      // greedy label thinning: drop labels that would overlap the previous one
      const x = xOf(p.x)
      const half = cat.length * 2.6
      if (x - half < lastEnd + 4) return
      lastEnd = x + half
      svgEl(
        svg,
        'text',
        {
          x: String(x),
          y: labelY,
          class: 'doc-chart-axis-label',
          'text-anchor': 'middle',
          ...xStyle,
        },
        cat,
      )
    })
  }

  const maxSize = maxNum(
    all.map((p) => p.size ?? 0),
    0,
  )
  const rMax = Math.min(plotW, plotH) * 0.125
  pts.forEach((every, s) => {
    const points = every.filter((p) => ax.has(p.x) && ay.has(p.y))
    const color = seriesColor(chart, s)
    if (chart.series[s]?.line && points.length > 1) {
      svgEl(svg, 'polyline', {
        points: points.map((p) => `${xOf(p.x)},${yOf(p.y)}`).join(' '),
        fill: 'none',
        stroke: color,
        'stroke-width': '2',
      })
    }
    // scatterStyle "line"/"smooth" draws no point markers on lined series
    if (chart.kind === 'scatter' && !chart.markers && chart.series[s]?.line) return
    for (const p of points) {
      const bubble = chart.kind === 'bubble' && p.size !== null && maxSize > 0
      if (!bubble && chart.kind === 'scatter') {
        drawMarker(svg, xOf(p.x), yOf(p.y), s, color)
        continue
      }
      const r = bubble ? Math.max(3, rMax * Math.sqrt(Math.abs(p.size!) / maxSize)) : 3
      svgEl(svg, 'circle', {
        cx: String(xOf(p.x)),
        cy: String(yOf(p.y)),
        r: String(r),
        fill: color,
        ...(bubble ? { 'fill-opacity': '0.85', stroke: '#fff', 'stroke-width': '1' } : {}),
      })
    }
  })
}

/** horizontal bar charts (c:barDir="bar"): value axis on x, categories on y,
 * first category in the bottom row and series 1 at the bottom of each group, like Word */
export function drawAxesHorizontal(svg: SVGElement, chart: ChartDisplay, flat: ChartGeom): void {
  const rows = maxNum(
    chart.series.map((s) => s.values.length),
    Math.max(chart.categories.length, 1),
  )
  const { geom, grid: drawGrid, bar: drawBar } = plotDepth(svg, chart, flat, rows, true)
  const stacked = chart.grouping !== undefined
  const pct = chart.grouping === 'percentStacked'
  const sums = stacked ? stackSums(chart, rows) : null
  const norm = (value: number, c: number) =>
    pct ? (sums!.abs[c] > 0 ? (value / sums!.abs[c]) * 100 : 0) : value
  const values = stacked
    ? [...sums!.pos.map(norm), ...sums!.neg.map(norm)]
    : chart.series.flatMap((s) => s.values).filter((v): v is number => v !== null)
  const plotW = geom.width - geom.left - geom.right
  const plotH = geom.height - geom.top - geom.bottom
  const lo = stacked ? minNum(values, 0) : minNum(values, Infinity)
  const hi = maxNum(values, -Infinity)
  const most = stepsAcross(plotW, geom.labelPx, hi, pct ? '%' : '')
  const { marks, at, zero } = axisScale(lo, hi, most, chart.xAxis, pct, chart.depth && 0)
  const xOf = (v: number) => geom.left + at(v) * plotW
  const zeroX = xOf(zero)
  const slotH = plotH / rows

  // vertical gridlines with value labels along the bottom
  for (const v of marks) {
    const x = xOf(v)
    drawGrid(x, geom.top + plotH, plotH, {})
    if (chart.xAxis?.deleted || geom.noCatLabels) continue
    svgEl(
      svg,
      'text',
      {
        x: String(x),
        y: String(geom.height - geom.bottom + geom.labelPx * 1.6),
        class: 'doc-chart-axis-label',
        'text-anchor': 'middle',
        ...chartTextStyle(chart.xAxis?.fontPt, chart.xAxis?.color),
      },
      formatAxisValue(v) + (pct ? '%' : ''),
    )
  }
  drawAxisLines(svg, chart, geom, geom.height - geom.bottom, zeroX, {
    x: marks.map(xOf),
    y: places(geom.top + plotH, geom.top, rows + 1),
  })

  chart.categories.forEach((cat, c) => {
    if (c >= rows || chart.yAxis?.deleted) return
    svgEl(
      svg,
      'text',
      {
        x: String(geom.left - LABEL_GAP_EM * geom.labelPx),
        y: String(geom.top + plotH - slotH * c - slotH / 2 + geom.labelPx * 0.3),
        class: 'doc-chart-axis-label',
        'text-anchor': 'end',
        ...chartTextStyle(chart.yAxis?.fontPt, chart.yAxis?.color),
      },
      geom.fitLeft(cat),
    )
  })

  if (stacked) {
    const posBase = new Array<number>(rows).fill(0)
    const negBase = new Array<number>(rows).fill(0)
    const bar = barPlaces(chart, 1)
    chart.series.forEach((ser, s) => {
      ser.values.forEach((value, c) => {
        if (value === null || c >= rows) return
        const v = norm(value, c)
        const from = v >= 0 ? posBase[c] : negBase[c]
        const to = from + v
        const x0 = xOf(from)
        const x1 = xOf(to)
        const y = geom.top + plotH - slotH * (c + bar.at(0) + bar.width)
        const long = Math.max(1, Math.abs(x0 - x1))
        drawBar(Math.min(x0, x1), y, long, slotH * bar.width, seriesColor(chart, s))
        if (v >= 0) posBase[c] = to
        else negBase[c] = to
      })
    })
    return
  }

  const bar = barPlaces(chart, chart.series.length)
  chart.series.forEach((ser, s) => {
    ser.values.forEach((value, c) => {
      if (value === null) return
      const y = geom.top + plotH - slotH * (c + bar.at(s) + bar.width)
      const x0 = zeroX
      const x1 = xOf(value)
      const long = Math.max(1, Math.abs(x0 - x1))
      drawBar(Math.min(x0, x1), y, long, slotH * bar.width, seriesColor(chart, s))
    })
  })
}

/** pie / doughnut preview renders the first series only */
export function drawPie(svg: SVGElement, chart: ChartDisplay, geom: ChartGeom): void {
  const values = chart.series[0].values.map((v) => (v === null || v < 0 ? 0 : v))
  const total = values.reduce((a, b) => a + b, 0)
  if (total <= 0) return
  const availW = geom.width - (geom.sideLeft ?? 0) - (geom.sideRight ?? 0)
  const availH = geom.height - geom.top - geom.bottom
  const cx0 = (geom.sideLeft ?? 0) + availW / 2
  const tilt = ((chart.tilt ?? 90) * Math.PI) / 180
  // a tilted pie is flatter, and a quarter of its radius thick
  const [flat, thick] = [Math.sin(tilt), 0.25 * Math.cos(tilt)]
  const start = ((chart.sliceStart ?? 0) / 180 - 0.5) * Math.PI
  const labels = chart.dataLabels
  const explode = Math.min(Math.max(chart.explosionPct ?? 0, 0), 400) / 100
  // exploded slices and outside labels stay within the box: shrink the radius
  // in a place the file gives, the labels beside it stand outside
  const around = labels && !chart.plotBox ? 18 : 0
  const half = Math.min(availW / 2, availH / (2 * flat + thick))
  const most = Math.max(8, (half - around) / (1 + explode))
  const single = values.filter((v) => v > 0).length === 1
  const labelPx = (labels?.fontPt ?? 10) * PT_TO_PX
  let turned = start
  let fits = most
  const placed = values.map((value, i) => {
    const sweep = (value / total) * Math.PI * 2
    const mid = turned + sweep / 2
    turned += sweep
    const parts: string[] = []
    if (labels?.cat) parts.push(chart.categories[i] ?? '')
    if (labels?.val) parts.push(String(value))
    if (labels?.pct) parts.push(`${Math.round((value / total) * 100)}%`)
    const text = parts.join(', ')
    // bestFit: inside the slice when the arc at the label radius fits the text, else just outside
    const inside =
      labels?.position !== 'outEnd' && sweep * most * 0.65 >= text.length * labelPx * 0.6 && !single
    if (value > 0 && text && !inside && !chart.plotBox) {
      // the pie shrinks until the label beside it ends in the chart
      const cos = Math.abs(Math.cos(mid))
      const wide = chartTextPx(text, labelPx) * (cos > 0.1 ? 1 : 0.5)
      if (cos > 0.1) fits = Math.min(fits, ((availW / 2 - wide) / cos - 10) / (1 + explode))
    }
    return { text, inside }
  })
  const r = Math.max(most / 2, fits)
  const ri = (r * Math.min(Math.max(chart.holePct ?? 0, 0), 90)) / 100
  const cy0 = geom.top + (availH - r * thick) / 2
  let angle = start
  const slices = values.map((value, i) => {
    const from = angle
    angle += (value / total) * Math.PI * 2
    return { value, i, from, to: angle, mid: (from + angle) / 2 }
  })
  // the slices in front hide the sides of those behind
  if (thick > 1e-6) slices.sort((a, b) => Math.sin(a.mid) - Math.sin(b.mid))
  for (const { value, i, from, to, mid } of slices) {
    if (value === 0) continue
    const sweep = to - from
    const cx = cx0 + r * explode * Math.cos(mid)
    const cy = cy0 + r * flat * explode * Math.sin(mid)
    const at = (turn: number, radius: number) =>
      [cx + radius * Math.cos(turn), cy + radius * flat * Math.sin(turn)] as const
    const [x1, y1] = at(from, r)
    const [ix1, iy1] = at(from, ri)
    const [x2, y2] = at(to, r)
    const [ix2, iy2] = at(to, ri)
    const large = sweep > Math.PI ? 1 : 0
    if (thick > 1e-6) {
      const fill = `#${lumHex(pointColor(chart, 0, i).slice(1), 0.6, 0)}`
      const low = r * thick
      const side = (d: string) => svgEl(svg, 'path', { d, fill, class: 'doc-chart-side' })
      if (explode)
        for (const [x, y] of [at(from, r), at(to, r)])
          side(`M ${cx} ${cy} L ${x} ${y} L ${x} ${y + low} L ${cx} ${cy + low} Z`)
      // the rim is seen on the lower half, which a large slice can touch twice
      for (const lower of [0, 2 * Math.PI]) {
        const [a, b] = [Math.max(from, lower), Math.min(to, lower + Math.PI)]
        if (a >= b) continue
        const [[ax, ay], [bx, by]] = [at(a, r), at(b, r)]
        side(
          `M ${ax} ${ay} A ${r} ${r * flat} 0 0 1 ${bx} ${by} L ${bx} ${by + low} ` +
            `A ${r} ${r * flat} 0 0 0 ${ax} ${ay + low} Z`,
        )
      }
    }
    let d: string
    if (single) {
      d = `M ${cx - r} ${cy} A ${r} ${r * flat} 0 1 1 ${cx - r} ${cy - 0.01} Z`
      // reverse-sweep inner circle cuts the hole under the nonzero fill rule
      if (ri > 0) d += ` M ${cx - ri} ${cy} A ${ri} ${ri} 0 1 0 ${cx - ri} ${cy - 0.01} Z`
    } else if (ri > 0) {
      d =
        `M ${ix1} ${iy1} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} ` +
        `L ${ix2} ${iy2} A ${ri} ${ri} 0 ${large} 0 ${ix1} ${iy1} Z`
    } else {
      d = `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r * flat} 0 ${large} 1 ${x2} ${y2} Z`
    }
    svgEl(svg, 'path', { d, fill: pointColor(chart, 0, i), stroke: '#fff', 'stroke-width': '1' })
    if (!labels) continue
    const { text, inside } = placed[i]
    const lr = inside ? Math.max(ri, r * 0.65) : r + 10
    svgEl(
      svg,
      'text',
      {
        x: String(cx + lr * Math.cos(mid)),
        y: String(at(mid, lr)[1] + 3),
        class: inside ? 'doc-chart-axis-label doc-chart-label-in' : 'doc-chart-axis-label',
        ...chartTextStyle(labels.fontPt, labels.color),
        'text-anchor': inside
          ? 'middle'
          : Math.cos(mid) > 0.1
            ? 'start'
            : Math.cos(mid) < -0.1
              ? 'end'
              : 'middle',
      },
      text,
    )
  }
}
