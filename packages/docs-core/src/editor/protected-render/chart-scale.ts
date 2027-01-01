// SPDX-License-Identifier: Apache-2.0
// Word's automatic value axis and its tick marks (docs/spec/docs-word-fidelity.md, Charts, Axes)
import type { ChartAxis } from '@gladoffice/docx-engine'
import { chartTextPx, formatAxisValue, niceStep, PT_TO_PX } from './chart'

export interface AxisScale {
  /** the values that have a label */
  marks: number[]
  /** how far along the axis a value stands, 0 to 1 */
  at: (v: number) => number
  /** the same, past the ends for a value that is not on the axis */
  beyond: (v: number) => number
  /** whether a value is on the axis at all: the ends the file gives can leave some out */
  has: (v: number) => boolean
  /** where the other axis crosses: at zero, or at the end next to it */
  zero: number
}

/** the scale of `axis` for values from `lo` to `hi`, with at most `most` steps; `percent` ends at 100 */
export function axisScale(
  lo: number,
  hi: number,
  most: number,
  axis?: ChartAxis,
  percent = false,
  /** the room beyond the values, in parts of them; a 3-D chart has none */
  room = percent ? 0 : 0.05,
): AxisScale {
  // no values at all
  if (hi < lo) lo = hi = 0
  // a percentage is a fraction in the file
  const given = (v?: number) => (v === undefined ? undefined : percent ? v * 100 : v)
  let low = given(axis?.min)
  let high = given(axis?.max)
  if (low !== undefined && low >= (high ?? Math.max(hi, 0))) low = undefined
  if (high !== undefined && high <= (low ?? Math.min(lo, 0))) high = undefined
  // values that lie close together do not start at zero
  const near = lo > 0 && hi > lo && hi - lo <= hi / 6 && (high ?? hi) > lo
  const from = low ?? (near ? lo - (hi - lo) / 2 : Math.min(lo, 0))
  const to = high ?? Math.max(hi, 0)
  const head = (to - from) * room
  const bottom = low === undefined && from < 0 ? from - head : from
  const top = high === undefined && to > 0 ? to + head : to
  const own = given(axis?.step)
  const step =
    own && own > 0 && (top - bottom) / own <= 100
      ? own
      : niceStep((top - bottom || 1) / Math.max(1, most))
  // a step such as 0.1 divides its own multiples a little off
  const min = low ?? Math.floor(bottom / step + 1e-9) * step
  const max = high ?? Math.ceil(top / step - 1e-9) * step
  const span = max - min || step
  return {
    marks: Array.from({ length: Math.floor(span / step + 1e-6) + 1 }, (_, i) => min + step * i),
    at: (v) => Math.min(1, Math.max(0, (v - min) / span)),
    beyond: (v) => (v - min) / span,
    // the shares of a whole add up to 100 a little off
    has: (v) => Math.abs((v - min) / span - 0.5) <= 0.5 + 1e-9,
    zero: Math.min(min + span, Math.max(min, 0)),
  }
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
export function tickEnds(axis: ChartAxis | undefined, out: 1 | -1): [number, number] | undefined {
  const px = 3.17 * PT_TO_PX * out
  return axis?.ticks && [axis.ticks === 'in' ? 0 : px, axis.ticks === 'out' ? 0 : -px]
}
