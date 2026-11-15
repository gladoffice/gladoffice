// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Node as PmNode } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import type { ChartDisplay } from '@gladoffice/docx-engine'
import { ProtectedContentEditor, preventProtectedLineBreak, protectedText } from '../extensions'
import {
  seriesColor,
  pointColor,
  maxNum,
  minNum,
  niceStep,
  type ChartGeom,
  drawMarker,
  PT_TO_PX,
  chartTextStyle,
} from './chart'
import { drawAxisLines, svgEl, stackSums } from './chart-axes'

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
  const axis = (vals: number[]) => {
    let rawMax = maxNum(vals, -Infinity)
    let rawMin = minNum(vals, Infinity)
    // Excel-style auto minimum: anchor at 0 unless the data sits far above it
    // (date-serial x values must not squash the points against the right edge)
    if (rawMin > 0 && rawMin <= rawMax - rawMin) rawMin = 0
    if (rawMax < 0) rawMax = 0
    const step = niceStep((rawMax - rawMin) / 5 || 1)
    const min = Math.floor(rawMin / step) * step
    let max = Math.ceil(rawMax / step) * step || step
    if (rawMax > 0 && max <= rawMax + 1e-9) max += step
    return { min, max, step, span: max - min || 1 }
  }
  const ax = axis(all.map((p) => p.x))
  const ay = axis(all.map((p) => p.y))
  const plotW = geom.width - geom.left - geom.right
  const plotH = geom.height - geom.top - geom.bottom
  const xOf = (v: number) => geom.left + ((v - ax.min) / ax.span) * plotW
  const yOf = (v: number) => geom.top + plotH - ((v - ay.min) / ay.span) * plotH

  // horizontal gridlines with value labels, like the category charts
  const ySteps = Math.max(1, Math.round(ay.span / ay.step))
  for (let i = 0; i <= ySteps; i++) {
    const v = ay.min + ay.step * i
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
        x: String(geom.left - 6),
        y: String(y + 3),
        class: 'doc-chart-axis-label',
        'text-anchor': 'end',
      },
      formatAxisValue(v),
    )
  }
  drawAxisLines(svg, chart, geom, yOf(Math.max(ay.min, 0)), xOf(Math.max(ax.min, 0)))

  // x labels: date/text categories sit under their own data points (Word puts
  // the cached texts along the axis); numeric x gets plain scale ticks
  const catNumeric =
    chart.categories.length === 0 ||
    chart.categories.every((c) => c === '' || Number.isFinite(Number(c)))
  const labelY = String(geom.height - geom.bottom + 14)
  if (chart.xAxis?.deleted) {
    // no labels
  } else if (catNumeric) {
    const xSteps = Math.max(1, Math.round(ax.span / ax.step))
    for (let i = 0; i <= xSteps; i++) {
      const v = ax.min + ax.step * i
      svgEl(
        svg,
        'text',
        { x: String(xOf(v)), y: labelY, class: 'doc-chart-axis-label', 'text-anchor': 'middle' },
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
        { x: String(x), y: labelY, class: 'doc-chart-axis-label', 'text-anchor': 'middle' },
        cat,
      )
    })
  }

  const maxSize = maxNum(
    all.map((p) => p.size ?? 0),
    0,
  )
  const rMax = Math.min(plotW, plotH) * 0.125
  pts.forEach((points, s) => {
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
export function drawAxesHorizontal(svg: SVGElement, chart: ChartDisplay, geom: ChartGeom): void {
  const rows = maxNum(
    chart.series.map((s) => s.values.length),
    Math.max(chart.categories.length, 1),
  )
  const stacked = chart.grouping !== undefined
  const pct = chart.grouping === 'percentStacked'
  const sums = stacked ? stackSums(chart, rows) : null
  const norm = (value: number, c: number) =>
    pct ? (sums!.abs[c] > 0 ? (value / sums!.abs[c]) * 100 : 0) : value
  const values = stacked
    ? [...sums!.pos.map(norm), ...sums!.neg.map(norm)]
    : chart.series.flatMap((s) => s.values).filter((v): v is number => v !== null)
  const rawMax = maxNum(values, 0)
  const rawMin = minNum(values, 0)
  const step = niceStep((rawMax - rawMin) / 5 || 1)
  const min = Math.floor(rawMin / step) * step
  let max = Math.ceil(rawMax / step) * step || step
  if (!pct && rawMax > 0 && max <= rawMax + 1e-9) max += step
  const span = max - min || 1
  const plotW = geom.width - geom.left - geom.right
  const plotH = geom.height - geom.top - geom.bottom
  const xOf = (v: number) => geom.left + ((v - min) / span) * plotW
  const slotH = plotH / rows

  // vertical gridlines with value labels along the bottom
  const steps = Math.max(1, Math.round(span / step))
  for (let i = 0; i <= steps; i++) {
    const v = min + step * i
    const x = xOf(v)
    svgEl(svg, 'line', {
      x1: String(x),
      y1: String(geom.top),
      x2: String(x),
      y2: String(geom.height - geom.bottom),
      class: 'doc-chart-grid',
    })
    if (chart.xAxis?.deleted) continue
    svgEl(
      svg,
      'text',
      {
        x: String(x),
        y: String(geom.height - geom.bottom + 14),
        class: 'doc-chart-axis-label',
        'text-anchor': 'middle',
      },
      formatAxisValue(v) + (pct ? '%' : ''),
    )
  }
  drawAxisLines(svg, chart, geom, geom.height - geom.bottom, xOf(0))

  chart.categories.forEach((cat, c) => {
    if (c >= rows || chart.yAxis?.deleted) return
    svgEl(
      svg,
      'text',
      {
        x: String(geom.left - 6),
        y: String(geom.top + plotH - slotH * c - slotH / 2 + 3),
        class: 'doc-chart-axis-label',
        'text-anchor': 'end',
      },
      cat,
    )
  })

  if (stacked) {
    const posBase = new Array<number>(rows).fill(0)
    const negBase = new Array<number>(rows).fill(0)
    const barPad = slotH * 0.2
    chart.series.forEach((ser, s) => {
      ser.values.forEach((value, c) => {
        if (value === null || c >= rows) return
        const v = norm(value, c)
        const from = v >= 0 ? posBase[c] : negBase[c]
        const to = from + v
        const x0 = xOf(from)
        const x1 = xOf(to)
        svgEl(svg, 'rect', {
          x: String(Math.min(x0, x1)),
          y: String(geom.top + plotH - slotH * (c + 1) + barPad),
          width: String(Math.max(1, Math.abs(x0 - x1))),
          height: String(slotH - barPad * 2),
          fill: seriesColor(chart, s),
        })
        if (v >= 0) posBase[c] = to
        else negBase[c] = to
      })
    })
    return
  }

  const groupPad = slotH * 0.15
  const barH = (slotH - groupPad * 2) / chart.series.length
  chart.series.forEach((ser, s) => {
    ser.values.forEach((value, c) => {
      if (value === null) return
      const y = geom.top + plotH - slotH * c - groupPad - barH * (s + 1)
      const x0 = xOf(0)
      const x1 = xOf(value)
      svgEl(svg, 'rect', {
        x: String(Math.min(x0, x1)),
        y: String(y + barH * 0.08),
        width: String(Math.max(1, Math.abs(x0 - x1))),
        height: String(barH * 0.84),
        fill: seriesColor(chart, s),
      })
    })
  })
}

/** pie / doughnut preview renders the first series only */
export function drawPie(svg: SVGElement, chart: ChartDisplay, geom: ChartGeom): void {
  const values = chart.series[0].values.map((v) => (v === null || v < 0 ? 0 : v))
  const total = values.reduce((a, b) => a + b, 0)
  if (total <= 0) return
  const availW = geom.width - (geom.sideLeft ?? 0) - (geom.sideRight ?? 0)
  // only a top legend row shifts the pie; the default margins keep the old centering
  const topRow = geom.top - 12
  const availH = geom.height - topRow
  const cx0 = (geom.sideLeft ?? 0) + availW / 2
  const cy0 = topRow + availH / 2
  const labels = chart.dataLabels
  const explode = Math.min(Math.max(chart.explosionPct ?? 0, 0), 400) / 100
  // exploded slices and outside labels stay within the box: shrink the radius
  const r = Math.max(8, (Math.min(availW, availH) / 2 - (labels ? 28 : 16)) / (1 + explode))
  const ri = (r * Math.min(Math.max(chart.holePct ?? 0, 0), 90)) / 100
  const single = values.filter((v) => v > 0).length === 1
  let angle = -Math.PI / 2
  values.forEach((value, i) => {
    if (value === 0) return
    const sweep = (value / total) * Math.PI * 2
    const mid = angle + sweep / 2
    const cx = cx0 + r * explode * Math.cos(mid)
    const cy = cy0 + r * explode * Math.sin(mid)
    const x1 = cx + r * Math.cos(angle)
    const y1 = cy + r * Math.sin(angle)
    const ix1 = cx + ri * Math.cos(angle)
    const iy1 = cy + ri * Math.sin(angle)
    angle += sweep
    const x2 = cx + r * Math.cos(angle)
    const y2 = cy + r * Math.sin(angle)
    const ix2 = cx + ri * Math.cos(angle)
    const iy2 = cy + ri * Math.sin(angle)
    const large = sweep > Math.PI ? 1 : 0
    let d: string
    if (single) {
      d = `M ${cx - r} ${cy} A ${r} ${r} 0 1 1 ${cx - r} ${cy - 0.01} Z`
      // reverse-sweep inner circle cuts the hole under the nonzero fill rule
      if (ri > 0) d += ` M ${cx - ri} ${cy} A ${ri} ${ri} 0 1 0 ${cx - ri} ${cy - 0.01} Z`
    } else if (ri > 0) {
      d =
        `M ${ix1} ${iy1} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} ` +
        `L ${ix2} ${iy2} A ${ri} ${ri} 0 ${large} 0 ${ix1} ${iy1} Z`
    } else {
      d = `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z`
    }
    svgEl(svg, 'path', { d, fill: pointColor(chart, 0, i), stroke: '#fff', 'stroke-width': '1' })
    if (!labels) return
    const parts: string[] = []
    if (labels.cat) parts.push(chart.categories[i] ?? '')
    if (labels.val) parts.push(String(value))
    if (labels.pct) parts.push(`${Math.round((value / total) * 100)}%`)
    const text = parts.join(', ')
    const labelPx = labels.fontPt !== undefined ? labels.fontPt * PT_TO_PX : 10
    // bestFit: inside the slice when the arc at the label radius fits the text, else just outside
    const inside =
      labels.position !== 'outEnd' && sweep * r * 0.65 >= text.length * labelPx * 0.6 && !single
    const lr = inside ? Math.max(ri, r * 0.65) : r + 10
    svgEl(
      svg,
      'text',
      {
        x: String(cx + lr * Math.cos(mid)),
        y: String(cy + lr * Math.sin(mid) + 3),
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
  })
}

export function formatAxisValue(v: number): string {
  const rounded = Math.round(v * 100) / 100
  return Math.abs(rounded) >= 1000 ? String(Math.round(rounded)) : String(rounded)
}

/** Edit chart title / series names / category labels / cached values in place. */
export function wireChartEditing(
  dom: HTMLElement,
  getNode: () => PmNode,
  getPos: () => number | undefined,
  view: EditorView,
): (ProtectedContentEditor & { cleanup(): void }) | null {
  const chart = getNode().attrs.chartDisplay as ChartDisplay | null
  if (!chart) return null
  const targets = Array.from(dom.querySelectorAll<HTMLElement>('.doc-chart-cell, .doc-chart-title'))
  if (targets.length === 0) return null

  const setEditable = (editable: boolean) => {
    for (const target of targets)
      target.setAttribute('contenteditable', editable ? 'true' : 'false')
  }
  const commit = () => {
    const current = getNode()
    const model = current.attrs.chartDisplay as ChartDisplay | null
    if (!model) return
    const next: ChartDisplay = {
      ...model,
      categories: [...model.categories],
      series: model.series.map((s) => ({ ...s, values: [...s.values] })),
    }
    const title = dom.querySelector<HTMLElement>('.doc-chart-title')
    if (title && next.title !== undefined) next.title = protectedText(title).trim()
    for (const cat of Array.from(dom.querySelectorAll<HTMLElement>('.doc-chart-cat'))) {
      const c = parseInt(cat.dataset.cat ?? '', 10)
      if (c >= 0 && c < next.categories.length) next.categories[c] = protectedText(cat).trim()
    }
    for (const name of Array.from(
      dom.querySelectorAll<HTMLElement>('.doc-chart-name.doc-chart-cell'),
    )) {
      const s = parseInt(name.dataset.ser ?? '', 10)
      if (next.series[s]) next.series[s].name = protectedText(name).trim()
    }
    for (const cell of Array.from(dom.querySelectorAll<HTMLElement>('.doc-chart-val'))) {
      const s = parseInt(cell.dataset.ser ?? '', 10)
      const c = parseInt(cell.dataset.val ?? '', 10)
      const ser = next.series[s]
      if (!ser || c < 0 || c >= ser.values.length) continue
      const parsed = Number(protectedText(cell).trim().replace(/,/g, ''))
      // unparseable input keeps the original number instead of corrupting the cache
      if (Number.isFinite(parsed)) ser.values[c] = parsed
    }
    if (JSON.stringify(next) === JSON.stringify(model)) return
    const pos = getPos()
    if (typeof pos !== 'number') return
    view.dispatch(
      view.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, chartDisplay: next }),
    )
  }
  for (const target of targets) target.addEventListener('keydown', preventProtectedLineBreak)
  window.addEventListener('ai-docs-commit-tables', commit)
  return {
    setEditable,
    commit,
    cleanup: () => {
      for (const target of targets) target.removeEventListener('keydown', preventProtectedLineBreak)
      window.removeEventListener('ai-docs-commit-tables', commit)
    },
  }
}
