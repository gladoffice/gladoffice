// SPDX-License-Identifier: Apache-2.0
import { LIMITS } from '../../export/glad-limits'
import { t } from '../../i18n'
import type { ChartData } from '../../types'
import { toast } from '../overlays.svelte'
import { ui } from '../uiState.svelte'

/** Whether a chart may have this many categories and series; a toast says when not. What it has
 * already always may stay, and a PowerPoint chart has Excel's limit, 255 series and any number
 * of points (docs/spec/editors/design-objects.md, Charts). */
export function chartHolds(chart: ChartData, categories: number, series: number): boolean {
  const most = ui.pptx ? Infinity : LIMITS.chartCategories
  const fits =
    categories <= Math.max(most, chart.categories.length) &&
    series <= Math.max(LIMITS.chartSeries, chart.series.length)
  const full = ui.pptx
    ? 'A PowerPoint chart holds at most 255 series'
    : 'A chart holds at most 1,000 categories and 255 series'
  if (!fits) toast(t(full))
  return fits
}

/** Whether these titles and names fit the `.glad` file, which cuts longer ones; a toast says when
 * not. Those the chart `had` may stay, and a PowerPoint deck keeps any length. */
export function chartTextFits(texts: string[], had: string[] = []): boolean {
  const fits = ui.pptx || texts.every((s) => s.length <= LIMITS.name || had.includes(s))
  if (!fits) toast(t('Titles and names in a chart hold at most 500 characters'))
  return fits
}
