// SPDX-License-Identifier: Apache-2.0
// Bar race (docs/spec/motion.md, 2.5 and 9.10): a horizontal bar chart (one series) races
// through earlier periods (`periods`) to the chart as drawn: each period every bar grows
// or shrinks to that period's value and moves to its rank. Bars are slots of 250 % of
// their thickness apart (PowerPoint's gap width, 150 %); category 0 is at the bottom.
import type { MotionKeyframe } from '../frame'
import type { MotionEffect } from '../registry'
import { racePeriods } from '../chart-parts'
import { chartPart } from './chart-grow'
import { round } from './kit-b2'

/** each category's slot in a period: by value, smallest at the bottom */
function slots(values: number[]): number[] {
  const order = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const out = new Array<number>(values.length)
  order.forEach(([, i], slot) => (out[i] = slot))
  return out
}

export const barRace: MotionEffect = {
  id: 'bar-race',
  kind: 'entrance',
  duration: 3600,
  easing: 'glide',
  params: { periods: '', period: 1200 },
  keyframes: (ctx) => {
    const chart = ctx.chart
    if (!chart || chart.type !== 'bar' || !ctx.part) return chartPart(ctx)
    const i = ctx.part.index
    if (i >= chart.categories) return []
    const finals = Array.from({ length: chart.categories }, (_, k) => Number(chart.values[k]) || 0)
    const periods = racePeriods(ctx.params.periods).map((p) => finals.map((_, k) => p[k] ?? 0))
    if (!periods.length)
      return [
        { o: 0, sx: 0 },
        { o: 1, sx: 1 },
      ]
    const states = [...periods, finals]
    const final = finals[i]!
    return states.map((values, k): MotionKeyframe => {
      const slot = k === states.length - 1 ? i : slots(values)[i]!
      return {
        o: round(k / periods.length, 1e4),
        sx: final > 0 ? round(Math.min(10, Math.max(0, values[i]! / final)), 1e4) : 0,
        yp: (i - slot) * 250,
      }
    })
  },
  reduced: 'fade',
  pptx: null,
  video: 'exact; video only by default',
}
