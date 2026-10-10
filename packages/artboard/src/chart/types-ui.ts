// SPDX-License-Identifier: Apache-2.0
// Chart types as the UI shows them: icon and name (docs/spec/editors.md, Charts).
import {
  ChartArea,
  ChartBarBig,
  ChartColumnBig,
  ChartLine,
  ChartNoAxesCombined,
  ChartPie,
  ChartScatter,
  Donut,
  Radar,
} from 'lucide'
import type { ChartType } from '../types'

export const CHART_TYPE_UI: Record<ChartType, { icon: typeof ChartPie; name: string }> = {
  column: { icon: ChartColumnBig, name: 'Column chart' },
  bar: { icon: ChartBarBig, name: 'Bar chart' },
  line: { icon: ChartLine, name: 'Line chart' },
  area: { icon: ChartArea, name: 'Area chart' },
  pie: { icon: ChartPie, name: 'Pie chart' },
  doughnut: { icon: Donut, name: 'Doughnut chart' },
  scatter: { icon: ChartScatter, name: 'Scatter chart' },
  radar: { icon: Radar, name: 'Radar chart' },
  combo: { icon: ChartNoAxesCombined, name: 'Combo chart' },
}
