// SPDX-License-Identifier: Apache-2.0
// `colors` of add_chart and edit_chart (docs/spec/agent-editors.md, Chart colours) as the edit the
// chart writers know: a pie's or doughnut's slices, every other chart's series.
import { chartColorAt, type ChartColors } from '@gladoffice/platform/chart-colors'
import type { ChartStateEdit } from '../domain/chart-visual'

export function chartColorEdit(
  chart: {
    readonly chartTypes: readonly string[]
    readonly series: readonly { readonly values: readonly unknown[] }[]
  },
  colors: ChartColors,
  chartType?: string,
): Pick<ChartStateEdit, 'seriesColors' | 'pointColors'> {
  const pie = (chartType ? [chartType] : chart.chartTypes).some((t) => /pie|doughnut/i.test(t))
  const items = pie ? (chart.series[0]?.values ?? []) : chart.series
  const each = Array.isArray(colors)
    ? Object.fromEntries(items.map((_, i) => [String(i), chartColorAt(colors, i)!]))
    : { ...(colors as Record<string, string>) }
  return pie ? { pointColors: { '0': each } } : { seriesColors: each }
}
