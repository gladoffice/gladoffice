// SPDX-License-Identifier: Apache-2.0
// Drawing charts (docs/spec/editors.md, Charts): the PowerPoint chart layout is loaded
// on demand, the first time a chart is shown or exported.
import type { ChartElement } from '../types'

type Render = (data: ChartElement['chart'], width: number, height: number) => string
let render: Render | null = null
let loading: Promise<Render> | null = null

/** Load the chart renderer (once; a failed load is tried again on the next call). */
export function loadChartRenderer(): Promise<Render> {
  loading ??= import('@gladoffice/pptx-artboard/chart').then(
    (m) => (render = m.chartToSvg),
    (err: unknown) => {
      loading = null
      throw err
    },
  )
  return loading
}

/** The chart as an SVG document, or null until the renderer has loaded. */
export function chartSvgNow(el: ChartElement): string | null {
  return render ? render(el.chart, el.width, el.height) : null
}

/** do these elements hold a chart anywhere (groups included)? */
export const hasChart = (els: readonly { type: string; children?: unknown }[]): boolean =>
  els.some(
    (e) =>
      e.type === 'chart' ||
      (e.type === 'group' && hasChart(e.children as { type: string; children?: unknown }[])),
  )
