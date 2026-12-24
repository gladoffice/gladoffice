// SPDX-License-Identifier: Apache-2.0
// What upstream's chart reader leaves out: markers, lines, linear trendlines and where labels go
// (docs/spec/pptx-mapping.md, Charts)
import type { ChartModel, ChartSeries } from '../chart'
import { resolveColorNode } from '../color'
import type { Theme } from '../theme'

declare module '../chart' {
  interface ChartSeries {
    /** The explicit <c:marker><c:symbol> value (circle, square, diamond, none …) */
    markerSymbol?: string
    markerSizePt?: number
    markerColor?: string
    noLine?: boolean
    /** name: the trendline's own <c:name> (PowerPoint's legend shows "Linear (series)" without one) */
    linearTrendline?: { color?: string; widthPt?: number; dash?: string; name?: string }
  }
  interface ChartModel {
    /** c:dLbls/c:separator; absent uses the default comma and space */
    dataLabelSeparator?: string
    /** c:dLbls/c:dLblPos (outEnd, bestFit, ctr, inEnd, …), as a pie reads it */
    pieLabelPos?: string
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any -- parse trees are untyped, as in chart.ts */
const lineOf = (ln: any, theme: Theme | undefined) => ({
  color: resolveColorNode(ln?.['a:solidFill'], theme),
  widthPt: ln?.['@_w'] ? Number(ln['@_w']) / 12700 : undefined,
  dash: ln?.['a:prstDash']?.['@_val'],
})

export function readSeriesStyle(series: ChartSeries, ser: any, theme: Theme | undefined): void {
  const line = ser['c:spPr']?.['a:ln']
  if (line && typeof line === 'object' && 'a:noFill' in line) series.noLine = true
  const marker = ser['c:marker']
  const symbol = marker?.['c:symbol']?.['@_val']
  if (typeof symbol === 'string' && symbol) series.markerSymbol = symbol
  if (marker?.['c:size']) series.markerSizePt = Number(marker['c:size']['@_val'])
  series.markerColor = resolveColorNode(marker?.['c:spPr']?.['a:solidFill'], theme)
  const trend = ser['c:trendline']
  if (trend?.['c:trendlineType']?.['@_val'] !== 'linear') return
  const name = trend['c:name']
  series.linearTrendline = {
    ...lineOf(trend['c:spPr']?.['a:ln'], theme),
    ...(typeof name === 'string' || typeof name === 'number' ? { name: String(name) } : {}),
  }
}

const shows = (labels: any): boolean =>
  ['c:showVal', 'c:showPercent', 'c:showSerName', 'c:showCatName'].some(
    (key) => labels[key]?.['@_val'] === '1',
  )

/** `owners`: the chart's nodes that may hold c:dLbls, the nearest first */
export function readLabelStyle(model: ChartModel, owners: any[]): void {
  const all = owners.map((o) => o?.['c:dLbls']).filter(Boolean)
  const separator = all.find((d) => d['c:separator'] != null)?.['c:separator']
  if (separator != null) model.dataLabelSeparator = String(separator)
  const live = all.filter((d) => typeof d === 'object' && d['c:delete']?.['@_val'] !== '1')
  const pos =
    (live.find(shows) ?? {})['c:dLblPos'] ?? live.find((d) => d['c:dLblPos'])?.['c:dLblPos']
  if (typeof pos?.['@_val'] === 'string') model.pieLabelPos = pos['@_val']
}
