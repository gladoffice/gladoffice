// SPDX-License-Identifier: Apache-2.0
/** Charts: series colours, fonts and the chart style fields (docs/spec/stylepick.md 5.8.4, Chart). */
import type { ChartElement } from '@gladoffice/artboard/model'
import { paint } from './scheme'
import type { WriteCtx } from './text'

export function writeChart(el: ChartElement, ctx: WriteCtx): void {
  if (ctx.skip(el, 'chart')) return
  const { roles, style } = ctx
  const C = style.values.charts
  const n = C.seriesRoles.length
  const role = (i: number) => C.seriesRoles[i % n]!
  const chart = el.chart
  const pie = chart.type === 'pie' || chart.type === 'doughnut'
  chart.series.forEach((s, i) => {
    s.color = paint(roles, role(i), s.color)
    if (pie && i === 0)
      s.pointColors = chart.categories.map((_, j) =>
        paint(roles, role(j), s.pointColors?.[j] ?? undefined),
      )
    else if (s.pointColors)
      s.pointColors = s.pointColors.map((p) => (p === null ? null : paint(roles, role(i + 1), p)))
  })
  chart.fontFamily = style.values.fonts.body.family
  chart.color = paint(roles, C.fontRole, chart.color)
  chart.gridlines = C.gridlines
  if (C.gridlines) chart.gridColor = paint(roles, C.gridRole, chart.gridColor)
  else delete chart.gridColor
  Object.assign(chart, {
    lineWidth: C.lineWidth,
    barRadius: C.barRadius,
    fontSize: C.fontSize,
    dataLabels: C.dataLabels,
    marker: C.marker,
  })
  if (chart.background !== undefined) chart.background = paint(roles, 'surface', chart.background)
}
