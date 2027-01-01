// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The chart preview's SVG drawing, loaded on first use with the Docs print parts
// (apps/web/config/shared-helpers.ts, docsPrintParts): a chart block draws its plot once
// this arrives, so the opening carries none of it (docs-word-fidelity.md, Budgets).

import { t } from '../../i18n/locale'
import type { ChartDisplay } from '@gladoffice/docx-engine'
import {
  chartHeight,
  chartPlotWidth,
  chartTextPx,
  chartTextStyle,
  chartTitleRowPx,
  fitChartText,
  maxNum,
  pointColor,
  PT_TO_PX,
  roomAround,
  seriesColor,
  SVG_NS,
  wrapChartText,
  type ChartGeom,
} from './chart'
import { drawAxes, drawDataTable, drawMarker, LABEL_GAP_EM, svgEl, yLabels } from './chart-axes'
import { drawAxesHorizontal, drawPie, drawRadar, drawScatter } from './chart-plots'

// Word's distances (docs-word-fidelity.md, Charts), measured in its PDFs
const EDGE_PX = 11 * PT_TO_PX
/** from the left edge of a legend key to its text */
const KEY_EM = 0.81

/** text widths in the face the plot is drawn in; the estimate where nothing can measure */
function textMeasure(canvas: HTMLElement): (text: string, fontPx: number) => number {
  const ctx = document.createElement('canvas').getContext?.('2d')
  const family = getComputedStyle(canvas).fontFamily
  if (!ctx || !family) return chartTextPx
  return (text, fontPx) => {
    ctx.font = `${fontPx}px ${family}`
    return ctx.measureText(text).width
  }
}

function axisTitleStyle(axis: ChartDisplay['xAxis']): Record<string, string> {
  const { style = '' } = chartTextStyle(axis?.titleFont?.fontPt, axis?.titleFont?.color)
  return { style: axis?.titleFont?.bold === false ? `${style};font-weight:400` : style }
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
  const allNames = isPie
    ? chart.categories
    : chart.series.map((s, i) => s.name ?? t('editorChartSeries', { num: i + 1 }))
  const legendColor = (i: number) => (isPie ? pointColor(chart, 0, i) : seriesColor(chart, i))
  const showLegend =
    !chart.noLegend &&
    (isPie ? allNames.length > 0 : chart.series.length > 1 || chart.series.some((s) => s.name))
  // the title row renders above the SVG but Word draws the title inside the
  // drawing extent; shrink the plot so title + plot together fill heightPx,
  // or pagination gains ~22px per titled chart and drifts
  const titleRowPx = chartTitleRowPx(chart)
  const labelPx = (chart.xAxis?.fontPt ?? chart.yAxis?.fontPt ?? 10) * PT_TO_PX
  const legendPx = (chart.legendFontPt ?? 10) * PT_TO_PX
  const legendStyle = chartTextStyle(chart.legendFontPt, chart.legendColor)
  const textPx = textMeasure(canvas)
  const legendTextPx = (s: string) => textPx(s, legendPx)
  const width = chartPlotWidth(chart)
  const height = chartHeight(chart) - titleRowPx
  const edgeX = Math.min(EDGE_PX, width / 12)
  const edgeY = Math.min(EDGE_PX, chartHeight(chart) / 11)
  const cartesian = !isPie && !isRadar
  const down = roomAround(chartHeight(chart))
  down.take(titleRowPx + 2 * edgeY)
  const catLabelPx = cartesian && !chart.xAxis?.deleted ? down.take(1.48 * labelPx) : 0
  const tablePx = (chart.dataTable?.font?.fontPt ?? 10) * PT_TO_PX
  const tableH =
    chart.dataTable &&
    cartesian &&
    chart.kind !== 'scatter' &&
    chart.kind !== 'bubble' &&
    !(chart.kind === 'bar' && chart.horizontal)
      ? down.take((chart.series.length + 1) * tablePx * 1.6)
      : 0
  const dataTable = tableH ? chart.dataTable : undefined
  // l/r/tr legends stack vertically in a side gutter, like Word; other
  // positions (and legacy models without legendPos) keep the bottom row
  const beside = chart.legendPos === 'l' || chart.legendPos === 'r' || chart.legendPos === 'tr'
  // the entries of a long side legend stand closer together; those past the last place are left out
  const sideRoom = height - 2 * edgeY
  const sideCount = Math.min(allNames.length, Math.floor(sideRoom / (legendPx * 1.2)))
  const sideLegend = showLegend && beside && sideCount > 0
  const topLegend = showLegend && chart.legendPos === 't'
  const legendW = sideLegend
    ? Math.min(
        Math.round(width * 0.35),
        25.5 * PT_TO_PX + legendPx * KEY_EM + maxNum(allNames.map(legendTextPx), 0),
      )
    : 0
  const ownPlace = showLegend ? chart.legendBox : undefined
  const nameRoom = ownPlace
    ? ownPlace.w * width
    : sideLegend
      ? legendW - 16 * PT_TO_PX
      : width - 8 - 0.92 * legendPx
  const legendNames = allNames.map((name) =>
    fitChartText(name, nameRoom - KEY_EM * legendPx, legendPx, textPx),
  )
  // top and bottom legends wrap into centered rows when the entries overflow the width, like Word
  const legendEntryW = (i: number) => (KEY_EM + 0.92) * legendPx + legendTextPx(legendNames[i])
  const legendEntryH = Math.max(18, Math.round(legendPx * 1.8))
  let legendRows: number[][] = []
  if (showLegend && !beside) {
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
  const legendRowsPx = legendRows.length
    ? down.take((legendRows.length - 1) * legendEntryH + legendPx * 1.22 + 10.7 * PT_TO_PX)
    : 0
  if (!legendRowsPx) legendRows = []
  const titlePx = (axis?: ChartDisplay['xAxis']) =>
    (axis?.titleFont?.fontPt ?? 10) * PT_TO_PX * 1.22 + 7.8 * PT_TO_PX
  const legendLeft = sideLegend && chart.legendPos === 'l'
  const xTitle =
    cartesian && chart.xAxis?.title && down.take(titlePx(chart.xAxis))
      ? chart.xAxis.title
      : undefined
  const tableHeadW = dataTable
    ? (dataTable.keys ? 1.42 : 0.7) * tablePx +
      maxNum(
        allNames.map((s) => textPx(s, tablePx)),
        0,
      )
    : 0
  const gutter = Math.min(
    width * 0.4,
    Math.max(
      6.5 * PT_TO_PX + tableHeadW,
      chart.yAxis?.deleted || !cartesian
        ? edgeX
        : 6.5 * PT_TO_PX +
            LABEL_GAP_EM * labelPx +
            maxNum(
              yLabels(chart, height - 2 * edgeY - catLabelPx - tableH - legendRowsPx, labelPx).map(
                (s) => textPx(s, labelPx),
              ),
              0,
            ),
    ),
  )
  const across = roomAround(width)
  across.take(gutter)
  across.take(legendW)
  // Word draws the title of an axis that is not drawn itself
  const yTitle =
    cartesian && chart.yAxis?.title && across.take(titlePx(chart.yAxis))
      ? chart.yAxis.title
      : undefined
  const box = chart.plotBox
  const geom: ChartGeom = {
    width,
    height,
    left: gutter + (legendLeft ? legendW : 0) + (yTitle ? titlePx(chart.yAxis) : 0),
    right: sideLegend && !legendLeft ? legendW : edgeX,
    top: edgeY + (topLegend ? legendRowsPx : 0),
    bottom:
      (dataTable ? 6.8 * PT_TO_PX + tableH : edgeY + catLabelPx) +
      (topLegend ? 0 : legendRowsPx) +
      (xTitle ? titlePx(chart.xAxis) : 0),
    ...(sideLegend ? (legendLeft ? { sideLeft: legendW } : { sideRight: legendW }) : {}),
    ...(catLabelPx && !dataTable ? {} : { noCatLabels: true }),
    labelPx,
    labelLines: 1,
    fitLeft: (text) => {
      const room = box ? geom.left : gutter - 6.5 * PT_TO_PX
      return fitChartText(text, room - LABEL_GAP_EM * labelPx, labelPx, textPx)
    },
  }
  if (box) {
    const all = chartHeight(chart)
    geom.left = box.x * width
    geom.right = width - (box.x + box.w) * width
    // the title row stands above the drawing
    geom.top = Math.max(0, box.y * all - titleRowPx)
    geom.bottom = Math.max(0, height - ((box.y + box.h) * all - titleRowPx))
    if (isPie) Object.assign(geom, { sideLeft: geom.left, sideRight: geom.right })
  }
  // column charts wrap overflowing category labels inside their slot like Word
  if (cartesian && !(chart.kind === 'bar' && chart.horizontal) && !geom.noCatLabels) {
    const cols = Math.max(chart.categories.length, 1)
    const slotW = (geom.width - geom.left - geom.right) / cols
    const lines = maxNum(
      chart.categories.map((c) => wrapChartText(c, slotW - 4, labelPx).length),
      1,
    )
    const lineH = Math.round(labelPx * 1.2)
    while (geom.labelLines < lines && down.take(lineH)) geom.labelLines++
    if (!box) geom.bottom += (geom.labelLines - 1) * lineH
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
  if (dataTable) {
    const headW = Math.min(tableHeadW, gutter - 6.5 * PT_TO_PX)
    drawDataTable(svg, chart, geom, dataTable, tablePx, headW, textPx)
  }

  const plotMidY = geom.top + (geom.height - geom.top - geom.bottom) / 2
  if (yTitle) {
    const x = (legendLeft ? legendW : 0) + 6.5 * PT_TO_PX + titlePx(chart.yAxis) * 0.5
    svgEl(
      svg,
      'text',
      {
        x: String(x),
        y: String(plotMidY),
        class: 'doc-chart-axis-title',
        'text-anchor': 'middle',
        transform: `rotate(-90 ${x} ${plotMidY})`,
        ...axisTitleStyle(chart.yAxis),
      },
      yTitle,
    )
  }
  if (xTitle) {
    const legendRow = topLegend ? 0 : legendRowsPx
    svgEl(
      svg,
      'text',
      {
        x: String(geom.left + (geom.width - geom.left - geom.right) / 2),
        y: String(geom.height - legendRow - EDGE_PX),
        class: 'doc-chart-axis-title',
        'text-anchor': 'middle',
        ...axisTitleStyle(chart.xAxis),
      },
      xTitle,
    )
  }

  // line-like series get a line key (with the marker); fills get a swatch
  const lineKey =
    chart.kind === 'line' ||
    (isRadar && chart.radarStyle !== 'filled') ||
    (chart.kind === 'scatter' && chart.series.some((s) => s.line))
  const keyPx = legendPx * 0.55
  /** y is the baseline of the entry's text, which the key stands on */
  const drawEntry = (x: number, y: number, i: number) => {
    drawKey(x, y, i)
    svgEl(
      svg,
      'text',
      {
        x: String(x + legendPx * KEY_EM),
        y: String(y),
        class: 'doc-chart-axis-label',
        ...legendStyle,
      },
      legendNames[i],
    )
  }
  const drawKey = (x: number, y: number, i: number) => {
    if (lineKey) {
      svgEl(svg, 'line', {
        x1: String(x - keyPx / 2),
        y1: String(y - keyPx / 2),
        x2: String(x + keyPx),
        y2: String(y - keyPx / 2),
        stroke: legendColor(i),
        'stroke-width': '2',
      })
      if (chart.markers) drawMarker(svg, x + keyPx / 4, y - keyPx / 2, i, legendColor(i))
    } else {
      svgEl(svg, 'rect', {
        x: String(x),
        y: String(y - keyPx),
        width: String(keyPx),
        height: String(keyPx),
        fill: legendColor(i),
      })
    }
  }
  // stacked charts list the top series first in a side legend, like Word
  const order = legendNames.map((_, i) => i)
  if (sideLegend && chart.grouping && !(chart.kind === 'bar' && chart.horizontal)) order.reverse()
  if (ownPlace) {
    // as many columns as fit, each as wide as the longest entry, with the free width shared out
    const entryW = KEY_EM * legendPx + maxNum(legendNames.map(legendTextPx), 0)
    const room = ownPlace.w * width
    const cols = Math.min(order.length, Math.max(1, Math.floor(room / (entryW + 0.5 * legendPx))))
    const gap = Math.max(0, (room - cols * entryW) / (cols + 1))
    const rowH = (ownPlace.h * (height + titleRowPx)) / Math.ceil(order.length / cols)
    order.forEach((i, n) => {
      const x = ownPlace.x * width + gap + (n % cols) * (entryW + gap)
      const middle = (Math.floor(n / cols) + 0.5) * rowH
      const y = ownPlace.y * (height + titleRowPx) - titleRowPx + middle + 0.3 * legendPx
      drawEntry(x, y, i)
    })
  } else if (sideLegend) {
    const entryH = Math.min(legendEntryH, (height - geom.top - edgeY) / sideCount)
    const x0 = legendLeft ? 9.5 * PT_TO_PX : geom.width - legendW + 16 * PT_TO_PX
    const y0 =
      chart.legendPos === 'tr'
        ? geom.top
        : Math.max(geom.top, (geom.height - sideCount * entryH) / 2)
    order.slice(0, sideCount).forEach((i, row) => {
      const y = y0 + entryH * row
      drawEntry(x0, y + entryH * 0.65, i)
    })
  } else {
    legendRows.forEach((row, r) => {
      const rowW = row.reduce((w, i) => w + legendEntryW(i), 0) - 0.92 * legendPx
      let x = (geom.width - rowW) / 2
      const last = topLegend
        ? geom.top - legendPx * 0.44 - 11.8 * PT_TO_PX
        : geom.height - legendPx * 0.22 - 9.6 * PT_TO_PX
      const y = last - (legendRows.length - 1 - r) * legendEntryH
      for (const i of row) {
        drawEntry(x, y, i)
        x += legendEntryW(i)
      }
    })
  }

  canvas.replaceChildren(svg)
}
