// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The chart preview's SVG drawing, loaded on first use with the Docs print parts
// (apps/web/config/shared-helpers.ts, docsPrintParts): a chart block draws its plot once
// this arrives, so the opening carries none of it (docs-word-fidelity.md, Budgets).

import { t } from '../../i18n/locale'
import type { ChartDisplay } from '@gladoffice/docx-engine'
import {
  chartPlotWidth,
  chartTextPx,
  chartTextStyle,
  chartTitleRowPx,
  maxNum,
  pointColor,
  PT_TO_PX,
  seriesColor,
  SVG_NS,
  wrapChartText,
  type ChartGeom,
} from './chart'
import { drawAxes, drawDataTable, drawMarker, svgEl } from './chart-axes'
import { drawAxesHorizontal, drawPie, drawRadar, drawScatter } from './chart-plots'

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
