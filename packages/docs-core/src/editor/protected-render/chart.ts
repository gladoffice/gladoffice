// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { isCjk } from '../../line-metrics'
import { t } from '../../i18n/locale'
import { lumHex, type ChartDisplay } from '@gladoffice/docx-engine'
import { DomSpec } from '../extensions'
import { drawDataTable, svgEl, drawAxes } from './chart-axes'
import { drawRadar, drawScatter, drawAxesHorizontal, drawPie, formatAxisValue } from './chart-plots'

// ---- embedded charts: SVG preview + editable data grid ----

/** Office theme default accent colors, used for new charts / theme-less docs */
const CHART_PALETTE = ['4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47']

/** series/point cycle color; repeat rounds darken like Word (accentN lumMod 60%) */
function chartColor(chart: ChartDisplay, i: number): string {
  const palette = chart.palette?.length ? chart.palette : CHART_PALETTE
  const base = palette[i % palette.length]
  const round = Math.floor(i / palette.length)
  return `#${round > 0 ? lumHex(base, 0.6 ** round, 0) : base}`
}

/** explicit c:ser fill beats the style cycle */
export function seriesColor(chart: ChartDisplay, s: number): string {
  const explicit = chart.series[s]?.color
  return explicit ? `#${explicit}` : chartColor(chart, s)
}

/** per-point fill (pie slices): c:dPt beats the cycle */
export function pointColor(chart: ChartDisplay, s: number, i: number): string {
  const explicit = chart.series[s]?.pointColors?.[i]
  return explicit ? `#${explicit}` : chartColor(chart, i)
}

/**
 * Iterative max/min, for arrays whose length comes from the document. A chart
 * part may declare up to MAX_CHART_CACHE_POINTS cached points while carrying a
 * handful of <c:pt>, and cachePoints densifies the array to the declared count,
 * so `categories` and the series `values` reach this file a million long.
 * Spreading one of those into a Math.max/Math.min call overflows the argument
 * limit (V8 throws at roughly 200k arguments). `seed` carries the extra value
 * the spread call mixed in, and keeps the empty-array results of a bare
 * Math.max() / Math.min() (-Infinity / Infinity).
 */
export function maxNum(values: ArrayLike<number>, seed: number): number {
  let out = seed
  for (let i = 0; i < values.length; i++) out = Math.max(out, values[i])
  return out
}

export function minNum(values: ArrayLike<number>, seed: number): number {
  let out = seed
  for (let i = 0; i < values.length; i++) out = Math.min(out, values[i])
  return out
}

/**
 * Chart preview + data grid. The grid is a chart data sheet
 * (rows = series, columns = categories); its cells and the title become
 * editable on double-click, everything else stays protected.
 */
export function renderChartSpec(chart: ChartDisplay): DomSpec {
  const frame: DomSpec[] = []
  if (chart.title !== undefined) {
    const titleCss = [
      chart.titleFontPt !== undefined
        ? `font-size:${chart.titleFontPt}pt;height:${chartTitleRowPx(chart)}px;` +
          `line-height:${Math.round(chart.titleFontPt * PT_TO_PX * 1.2)}px`
        : '',
      chart.titleColor ? `color:#${chart.titleColor}` : '',
    ].filter(Boolean)
    const titleStyle: Record<string, string> = titleCss.length ? { style: titleCss.join(';') } : {}
    frame.push([
      'div',
      { class: 'doc-chart-title', contenteditable: 'false', ...titleStyle },
      chart.title || '\u00a0',
    ])
  }
  // SVG preview drawn imperatively after mount (renderSpec has no SVG namespace)
  frame.push(['div', { class: 'doc-chart-canvas' }])
  // the chart-area border encloses title + plot; an inset shadow keeps the
  // wp:extent box size, which a CSS border would grow
  const children: DomSpec[] = [
    [
      'div',
      {
        class: 'doc-chart-frame',
        style:
          `width:${chartPlotWidth(chart)}px` +
          (chart.frameLine ? `;box-shadow:inset 0 0 0 1px #${chart.frameLine}` : '') +
          (chart.frameFill ? `;background:#${chart.frameFill}` : ''),
      },
      ...frame,
    ],
  ]

  const colCount = maxNum(
    chart.series.map((s) => s.values.length),
    chart.categories.length,
  )
  const headCells: DomSpec[] = [['th', { class: 'doc-chart-corner' }, '\u00a0']]
  for (let c = 0; c < colCount; c++) {
    headCells.push([
      'th',
      { class: 'doc-chart-cell doc-chart-cat', 'data-cat': String(c), contenteditable: 'false' },
      chart.categories[c] || '\u00a0',
    ])
  }
  const rows: DomSpec[] = [['tr', {}, ...headCells]]
  chart.series.forEach((ser, s) => {
    const cells: DomSpec[] = [
      [
        'th',
        {
          class: `doc-chart-name${ser.name !== undefined ? ' doc-chart-cell' : ''}`,
          'data-ser': String(s),
          contenteditable: 'false',
          style: `border-left-color:${seriesColor(chart, s)}`,
        },
        ser.name ?? t('editorChartSeries', { num: s + 1 }),
      ],
    ]
    for (let c = 0; c < colCount; c++) {
      const value = ser.values[c]
      cells.push([
        'td',
        {
          // cache gaps have no pt to patch; they stay read-only
          class: value === null ? 'doc-chart-gap' : 'doc-chart-cell doc-chart-val',
          'data-ser': String(s),
          'data-val': String(c),
          contenteditable: 'false',
        },
        value === null || value === undefined ? '' : String(value),
      ])
    }
    rows.push(['tr', {}, ...cells])
  })
  children.push(['table', { class: 'doc-chart-data' }, ...rows])

  return ['div', { class: 'doc-chart' }, ...children]
}

export const SVG_NS = 'http://www.w3.org/2000/svg'

/** round up to a 1/2/5×10ⁿ "nice" axis step */
export function niceStep(target: number): number {
  const pow = 10 ** Math.floor(Math.log10(Math.max(target, 1e-9)))
  const n = target / pow
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow
}

export interface ChartGeom {
  width: number
  height: number
  left: number
  right: number
  top: number
  bottom: number
  /** side-legend gutters; pies center in the remaining box (axes use left/right) */
  sideLeft?: number
  sideRight?: number
  /** a data table under the plot carries the category texts */
  noCatLabels?: boolean
  /** axis tick-label size in px (explicit c:txPr sz, else 10) */
  labelPx?: number
}

export function chartPlotWidth(chart: ChartDisplay): number {
  return Math.min(chart.widthPx ?? 560, CHART_MAX_WIDTH_PX)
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

/** widest a chart draws at; the resize handle clamps to this too so mouseup never snaps back */
export const CHART_MAX_WIDTH_PX = 660

/** height of the title row above the plot SVG; heightPx = title row + plot,
 * so the resize write-back must add it before storing the measured SVG height */
export const CHART_TITLE_ROW_PX = 22
export const PT_TO_PX = 96 / 72

/** estimated text advance at a font size: CJK glyphs ~1em, Latin ~0.7em (0.55em at title sizes) */
function chartTextPx(text: string, fontPx: number, latinEm = 0.7): number {
  return [...text].reduce((w, ch) => w + fontPx * (isCjk(ch.codePointAt(0) ?? 0) ? 1 : latinEm), 0)
}

/** greedy word wrap (CJK breaks anywhere) for category labels that overflow their slot */
export function wrapChartText(text: string, maxPx: number, fontPx: number): string[] {
  const lines: string[] = []
  let cur = ''
  for (const ch of text) {
    if (cur && chartTextPx(cur + ch, fontPx) > maxPx && lines.length < 2) {
      const space = cur.lastIndexOf(' ')
      if (space > 0 && !isCjk(ch.codePointAt(0) ?? 0)) {
        lines.push(cur.slice(0, space))
        cur = cur.slice(space + 1) + ch
      } else {
        lines.push(cur)
        cur = ch
      }
    } else cur += ch
  }
  if (cur) lines.push(cur)
  return lines.length ? lines : [text]
}

/** title row height; an explicit c:title size wraps inside the chart width like Word */
export function chartTitleRowPx(chart: ChartDisplay): number {
  if (chart.title === undefined) return 0
  if (chart.titleFontPt === undefined) return CHART_TITLE_ROW_PX
  const fontPx = chart.titleFontPt * PT_TO_PX
  const lines = Math.max(
    1,
    Math.ceil(chartTextPx(chart.title, fontPx, 0.55) / Math.max(1, chartPlotWidth(chart) - 16)),
  )
  return Math.round(lines * fontPx * 1.2 + 6)
}

/** inline size/color of document-authored chart text (beats the class defaults) */
export function chartTextStyle(fontPt?: number, color?: string): Record<string, string> {
  const decls: string[] = []
  if (fontPt !== undefined) decls.push(`font-size:${Math.round(fontPt * PT_TO_PX * 10) / 10}px`)
  if (color) decls.push(`fill:#${color}`)
  return decls.length ? { style: decls.join(';') } : {}
}

/** c:numFmt subset for data labels: decimals from the 0s after '.', ',' switches grouping on */
export function formatDataLabel(value: number, fmt?: string): string {
  if (!fmt || fmt === 'General') return formatAxisValue(value)
  const decimals = /\.(0+)/.exec(fmt)?.[1].length ?? 0
  const [int, frac] = Math.abs(value).toFixed(decimals).split('.')
  const grouped = fmt.includes(',') ? int.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : int
  return (value < 0 ? '-' : '') + grouped + (frac ? `.${frac}` : '')
}

/** draw the read-only SVG preview into the node's .doc-chart-canvas */
export function drawChartSvg(dom: HTMLElement, chart: ChartDisplay | null): void {
  const canvas = dom.querySelector<HTMLElement>('.doc-chart-canvas')
  if (!canvas || !chart?.series.length) return
  // series-name legend inside the SVG: the data grid is an editing affordance
  // (hidden unless the block is selected), so the printed chart must carry the
  // legend itself, like Word/LibreOffice output. Pie legends list the
  // categories (one colored slice each), not the series.
  const isPie = chart.kind === 'pie'
  const isRadar = chart.kind === 'radar'
  const legendNames = isPie
    ? chart.categories
    : chart.series.map((s, i) => s.name ?? t('editorChartSeries', { num: i + 1 }))
  const legendColor = (i: number) => (isPie ? pointColor(chart, 0, i) : seriesColor(chart, i))
  const showLegend =
    !chart.noLegend &&
    (isPie ? legendNames.length > 0 : chart.series.length > 1 || chart.series.some((s) => s.name))
  // the title row renders above the SVG but Word draws the title inside the
  // drawing extent; shrink the plot so title + plot together fill heightPx,
  // or pagination gains ~22px per titled chart and drifts
  const titleRowPx = chartTitleRowPx(chart)
  const axisPt = chart.xAxis?.fontPt ?? chart.yAxis?.fontPt
  const labelPx = axisPt !== undefined ? axisPt * PT_TO_PX : 10
  const legendPx = chart.legendFontPt !== undefined ? chart.legendFontPt * PT_TO_PX : 10
  // horizontal bars put category labels on the y axis; reserve room for the longest one
  const catLabelPx = (s: string) => chartTextPx(s, labelPx)
  const legendTextPx = (s: string) => chartTextPx(s, legendPx)
  const maxCatPx = maxNum(chart.categories.map(catLabelPx), 0)
  const width = chartPlotWidth(chart)
  // l/r/tr legends stack vertically in a side gutter, like Word; other
  // positions (and legacy models without legendPos) keep the bottom row
  const sideLegend =
    showLegend && (chart.legendPos === 'l' || chart.legendPos === 'r' || chart.legendPos === 'tr')
  const topLegend = showLegend && chart.legendPos === 't'
  const legendW = sideLegend
    ? Math.min(Math.round(width * 0.35), 20 + maxNum(legendNames.map(legendTextPx), 0))
    : 0
  // bottom legends wrap into centered rows when the entries overflow the width, like Word
  const legendEntryW = (i: number) => 14 + legendTextPx(legendNames[i]) + 12
  const legendEntryH = Math.max(18, Math.round(legendPx * 1.8))
  const legendRows: number[][] = []
  if (showLegend && !sideLegend && !topLegend) {
    let row: number[] = []
    let rowW = 0
    legendNames.forEach((_, i) => {
      if (row.length > 0 && rowW + legendEntryW(i) > width - 8) {
        legendRows.push(row)
        row = []
        rowW = 0
      }
      row.push(i)
      rowW += legendEntryW(i)
    })
    if (row.length > 0) legendRows.push(row)
  }
  const bottomLegendPx = legendRows.length * legendEntryH
  const legendLeft = sideLegend && chart.legendPos === 'l'
  const cartesian = !isPie && !isRadar
  const xTitle = cartesian && !chart.xAxis?.deleted ? chart.xAxis?.title : undefined
  const yTitle = cartesian && !chart.yAxis?.deleted ? chart.yAxis?.title : undefined
  const tableRowH = 14
  const dataTable =
    chart.dataTable &&
    cartesian &&
    chart.kind !== 'scatter' &&
    chart.kind !== 'bubble' &&
    !(chart.kind === 'bar' && chart.horizontal)
      ? chart.dataTable
      : undefined
  const tableH = dataTable ? (chart.series.length + 1) * tableRowH : 0
  const geom: ChartGeom = {
    width,
    height: (chart.heightPx ?? 240) - titleRowPx,
    // also capped against the chart's own width: resize allows 120px-wide
    // charts, and a gutter wider than the plot would flip plotW negative
    left:
      (chart.kind === 'bar' && chart.horizontal
        ? Math.min(140, width * 0.4, 16 + maxCatPx)
        : Math.round(4.6 * labelPx)) +
      (legendLeft ? legendW : 0) +
      (yTitle ? 14 : 0),
    right: 12 + (sideLegend && !legendLeft ? legendW : 0),
    top: 12 + (topLegend ? 18 : 0),
    bottom:
      (dataTable ? 4 + tableH : Math.round(2.6 * labelPx)) + bottomLegendPx + (xTitle ? 14 : 0),
    ...(sideLegend ? (legendLeft ? { sideLeft: legendW } : { sideRight: legendW }) : {}),
    ...(dataTable ? { noCatLabels: true } : {}),
    labelPx,
  }
  // column charts wrap overflowing category labels inside their slot like Word
  if (cartesian && !(chart.kind === 'bar' && chart.horizontal) && !geom.noCatLabels) {
    const cols = Math.max(chart.categories.length, 1)
    const slotW = (geom.width - geom.left - geom.right) / cols
    const lines = maxNum(
      chart.categories.map((c) => wrapChartText(c, slotW - 4, labelPx).length),
      1,
    )
    geom.bottom += (lines - 1) * Math.round(labelPx * 1.2)
  }
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('viewBox', `0 0 ${geom.width} ${geom.height}`)
  svg.setAttribute('class', 'doc-chart-svg')
  svg.style.width = `${geom.width}px`
  svg.style.height = `${geom.height}px`

  if (isPie) drawPie(svg, chart, geom)
  else if (isRadar) drawRadar(svg, chart, geom)
  else if (chart.kind === 'scatter' || chart.kind === 'bubble') drawScatter(svg, chart, geom)
  else if (chart.kind === 'bar' && chart.horizontal) drawAxesHorizontal(svg, chart, geom)
  else drawAxes(svg, chart, geom)
  if (dataTable) drawDataTable(svg, chart, geom, dataTable, tableRowH)

  const plotMidY = geom.top + (geom.height - geom.top - geom.bottom) / 2
  if (yTitle) {
    const x = (legendLeft ? legendW : 0) + 10
    svgEl(
      svg,
      'text',
      {
        x: String(x),
        y: String(plotMidY),
        class: 'doc-chart-axis-title',
        'text-anchor': 'middle',
        transform: `rotate(-90 ${x} ${plotMidY})`,
      },
      yTitle,
    )
  }
  if (xTitle) {
    const legendRow = bottomLegendPx
    svgEl(
      svg,
      'text',
      {
        x: String(geom.left + (geom.width - geom.left - geom.right) / 2),
        y: String(geom.height - legendRow - 4),
        class: 'doc-chart-axis-title',
        'text-anchor': 'middle',
      },
      xTitle,
    )
  }

  // line-like series get a line key (with the marker); fills get a swatch
  const lineKey =
    chart.kind === 'line' ||
    (isRadar && chart.radarStyle !== 'filled') ||
    (chart.kind === 'scatter' && chart.series.some((s) => s.line))
  const drawKey = (x: number, y: number, i: number) => {
    if (lineKey) {
      svgEl(svg, 'line', {
        x1: String(x - 3),
        y1: String(y + 4),
        x2: String(x + 11),
        y2: String(y + 4),
        stroke: legendColor(i),
        'stroke-width': '2',
      })
      if (chart.markers) drawMarker(svg, x + 4, y + 4, i, legendColor(i))
    } else {
      svgEl(svg, 'rect', {
        x: String(x),
        y: String(y),
        width: '8',
        height: '8',
        fill: legendColor(i),
      })
    }
  }
  // stacked charts list the top series first in a side legend, like Word
  const order = legendNames.map((_, i) => i)
  if (sideLegend && chart.grouping && !(chart.kind === 'bar' && chart.horizontal)) order.reverse()
  if (sideLegend) {
    const entryH = 16
    const x0 = legendLeft ? 4 : geom.width - legendW + 4
    const y0 =
      chart.legendPos === 'tr'
        ? geom.top
        : Math.max(geom.top, (geom.height - legendNames.length * entryH) / 2)
    order.forEach((i, row) => {
      const y = y0 + entryH * row
      drawKey(x0, y, i)
      svgEl(
        svg,
        'text',
        { x: String(x0 + 12), y: String(y + 8), class: 'doc-chart-axis-label' },
        legendNames[i],
      )
    })
  } else if (showLegend && !topLegend) {
    legendRows.forEach((row, r) => {
      const rowW = row.reduce((w, i) => w + legendEntryW(i), 0) - 12
      let x = (geom.width - rowW) / 2
      const y = geom.height - bottomLegendPx + r * legendEntryH + 3
      for (const i of row) {
        drawKey(x, y, i)
        svgEl(
          svg,
          'text',
          {
            x: String(x + 14),
            y: String(y + 8),
            class: 'doc-chart-axis-label',
            ...chartTextStyle(chart.legendFontPt),
          },
          legendNames[i],
        )
        x += legendEntryW(i)
      }
    })
  } else if (showLegend) {
    const slot = geom.width / legendNames.length
    const rowY = 4
    legendNames.forEach((name, i) => {
      const cx = slot * i + slot / 2
      drawKey(cx - Math.min(name.length * 3.2, slot / 2 - 14) - 12, rowY, i)
      svgEl(
        svg,
        'text',
        {
          x: String(cx),
          y: String(rowY + 8),
          class: 'doc-chart-axis-label',
          'text-anchor': 'middle',
        },
        name,
      )
    })
  }

  canvas.replaceChildren(svg)
}
