// SPDX-License-Identifier: Apache-2.0
/** `combo`: clustered columns with the last series as a line on a secondary axis */
export type ChartType =
  'column' | 'bar' | 'line' | 'area' | 'pie' | 'doughnut' | 'scatter' | 'radar' | 'combo'

export type ChartPalette = 'office' | 'blue' | 'warm' | 'cool' | 'mono'

export interface ChartSeriesData {
  name: string
  /** one per category; null for a blank */
  values: (number | null)[]
  color?: string
  /** a point's own colour (pie wedges, single bars) */
  pointColors?: (string | null)[]
  /** a combo chart's series: columns or a line (absent: the last series is the line) */
  plot?: 'column' | 'line'
  /** a combo chart's series on the secondary value axis (absent: the line is) */
  secondary?: boolean
}

/** a chart's data and options (docs/spec/editors.md, Charts) */
export interface ChartData {
  type: ChartType
  /** column and bar only */
  grouping?: 'clustered' | 'stacked' | 'percent'
  /** 3-D clustered columns or bars, or a 3-D pie */
  threeD?: boolean
  /** the category labels (scatter: the x values) */
  categories: string[]
  series: ChartSeriesData[]
  title?: string
  legend: 'none' | 'bottom' | 'top' | 'right' | 'left'
  dataLabels?: boolean
  dataLabelFmt?: string
  valAxisFmt?: string
  gridlines?: boolean
  axisTitles?: { category?: string; value?: string }
  palette?: ChartPalette
  fontFamily?: string
  color?: string
  /** the chart area's fill (chart styles) */
  background?: string
  /** the chart style last applied, 1–9 (Chart Design › Chart Styles) */
  style?: number
  /** px, 0.5–24: line, scatter and radar series and a combo's lines; absent 3 */
  lineWidth?: number
  /** 0–0.5 of a bar's thickness: columns and bars, not 3-D; dropped in PPTX */
  barRadius?: number
  /** 0–500: the gap between a category's bars and the next's, % of a bar; absent 150 */
  gapWidthPct?: number
  /** the major gridlines' colour, only with `gridlines` */
  gridColor?: string
  /** px, 8–120: the body text at the chart's own size (title 1.2×); absent 20 (10 pt) */
  fontSize?: number
  /** the points of line, scatter and radar series; absent: circles */
  marker?: ChartMarker
}

export const CHART_MARKERS = ['none', 'circle', 'square', 'diamond'] as const
export type ChartMarker = (typeof CHART_MARKERS)[number]
/** the numeric chart style fields' ranges, inclusive (`.glad` and the agent's chart ops) */
export const CHART_STYLE_RANGES = {
  lineWidth: [0.5, 24],
  barRadius: [0, 0.5],
  gapWidthPct: [0, 500],
  fontSize: [8, 120],
} as const
