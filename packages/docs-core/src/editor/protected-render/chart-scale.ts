// SPDX-License-Identifier: Apache-2.0
// Word's automatic value axis and its tick marks (docs/spec/docs-word-fidelity.md, Charts, Axes)
import type { ChartDisplay } from '@gladoffice/docx-engine'
import { chartTextPx, formatAxisValue, niceStep, PT_TO_PX } from './chart'

export interface AxisScale {
  min: number
  step: number
  span: number
}

/** the scale for values from `lo` to `hi`, with at most `most` steps; `exact` ends at `hi` */
export function axisScale(lo: number, hi: number, most: number, exact = false): AxisScale {
  // no values at all
  if (hi < lo) lo = hi = 0
  // values that lie close together do not start at zero
  const near = lo > 0 && hi > lo && hi - lo <= hi / 6
  const from = near ? lo - (hi - lo) / 2 : Math.min(lo, 0)
  const to = Math.max(hi, 0)
  const head = exact ? 0 : (to - from) * 0.05
  const bottom = from < 0 ? from - head : from
  const top = to > 0 ? to + head : to
  const step = niceStep((top - bottom || 1) / Math.max(1, most))
  const min = Math.floor(bottom / step) * step
  const max = Math.ceil(top / step) * step
  return { min, step, span: max - min || step }
}

/** the most steps on an axis as high as `px` */
export const stepsUp = (px: number, labelPx: number): number => Math.min(10, px / (1.9 * labelPx))

/** the most steps on an axis as wide as `px`, whose labels stand side by side */
export function stepsAcross(px: number, labelPx: number, hi: number, unit = ''): number {
  const label = chartTextPx(formatAxisValue(hi) + unit, labelPx)
  return Math.min(10, px / Math.max(3.2 * labelPx, label + labelPx))
}

/** `count` places at equal distances from `from` to `to` */
export const places = (from: number, to: number, count: number): number[] =>
  Array.from({ length: count }, (_, i) =>
    count > 1 ? from + ((to - from) * i) / (count - 1) : from,
  )

/** from the axis line to the two ends of a tick mark; `out` is the side away from the plot */
export function tickEnds(axis: ChartDisplay['xAxis'], out: 1 | -1): [number, number] | undefined {
  const px = 3.17 * PT_TO_PX * out
  return axis?.ticks && [axis.ticks === 'in' ? 0 : px, axis.ticks === 'out' ? 0 : -px]
}
