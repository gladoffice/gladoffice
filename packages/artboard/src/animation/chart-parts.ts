// SPDX-License-Identifier: Apache-2.0
// Effects that play on the parts of a chart (docs/spec/motion.md, 9.10): the marks of each
// category and the rest (lines, areas, pie wedges), which the chart SVG draws in groups
// keyed `data-para-index` (pptx-artboard chartSvg). Their schedule within the effect.
import type { CanvasElement, ElementAnimation } from '../types'
import { easing } from './easing'

/** the effects that play on a chart's parts */
const PART_EFFECTS: ReadonlySet<string> = new Set(['chart-grow', 'bar-race', 'chart-focus'])

/**
 * The marks of a chart's part that chart-focus moves (docs/spec/motion/build-batches.md,
 * Chart focus): a series' (`series-k`) or the band, as a CSS selector inside the part's
 * group; null for any other part.
 */
export function chartPartSelector(part: string): string | null {
  return /^(series-\d+|band)$/.test(part) ? `[data-motion-part="${part}"]` : null
}

/** a chart-focus part's opacity as drawn: the band is hidden until the effect shows it */
export const chartPartRest = (part: string): number => (part === 'band' ? 0 : 1)

/** the earlier periods of a bar race: one list of values per period, in category order */
export function racePeriods(spec: unknown): number[][] {
  if (typeof spec !== 'string' || !spec.trim()) return []
  return spec.split(';').map((p) => p.split(',').map((v) => Number(v.trim()) || 0))
}

interface PartTime {
  /** the part (`data-para-index`): a category, or the number of categories for the rest */
  index: number
  /** ms after the previous part starts (the first: the effect's own delay) */
  delay: number
  duration: number
}

/**
 * When each part of `el` plays for effect `a`, the rest first; null when the effect does
 * not play on parts (not a chart, or another effect).
 */
export function partTimes(el: CanvasElement, a: ElementAnimation): PartTime[] | null {
  if (el.type !== 'chart' || !PART_EFFECTS.has(a.effect)) return null
  const n = el.chart.categories.length
  const type = el.chart.type
  if (a.effect === 'bar-race') {
    const periods = racePeriods(a.params?.periods).length
    const period = Number(a.params?.period ?? 1200) || 1200
    const duration = periods ? period * periods : a.duration
    return [
      { index: n, delay: a.delay, duration },
      ...Array.from({ length: n }, (_, i) => ({ index: i, delay: 0, duration })),
    ]
  }
  const rest = { index: n, delay: a.delay, duration: a.duration }
  // a focus tour: every part for the whole run (its categories' groups only where marks are
  // grouped by category)
  if (a.effect === 'chart-focus')
    return type === 'pie' || type === 'doughnut' || type === 'radar' || n === 0
      ? [rest]
      : [
          rest,
          ...Array.from({ length: n }, (_, i) => ({ index: i, delay: 0, duration: a.duration })),
        ]
  // pies and doughnuts sweep as one; their wedges are the rest
  if (type === 'pie' || type === 'doughnut' || n === 0) return [rest]
  const stagger = Number(a.params?.stagger ?? 60) || 0
  if (type === 'column' || type === 'bar' || type === 'combo') {
    const duration = Math.max(Math.round(a.duration / 2), a.duration - stagger * (n - 1))
    return [
      rest,
      ...Array.from({ length: n }, (_, i) => ({ index: i, delay: i ? stagger : 0, duration })),
    ]
  }
  // a line draws from the left (its first point to its last, eased as the effect is):
  // each point pops when the line reaches it (the last when it is 98 % drawn: the
  // easing's tail is not seen), the last pop ending with the effect at the latest
  const ease = easing(a.easing ?? 'reveal')
  const reach = (x: number) => {
    let lo = 0
    let hi = 1
    for (let k = 0; k < 24; k++) {
      const mid = (lo + hi) / 2
      if (ease(mid) < x) lo = mid
      else hi = mid
    }
    return hi
  }
  const POP = 300
  const starts = Array.from({ length: n }, (_, i) =>
    Math.round(
      Math.min(
        reach(n > 1 ? Math.min(0.98, i / (n - 1)) : 0) * a.duration,
        Math.max(0, a.duration - POP),
      ),
    ),
  )
  return [
    rest,
    ...starts.map((at, i) => ({ index: i, delay: i ? at - starts[i - 1]! : 0, duration: POP })),
  ]
}

/** ms from the start of an effect to that of its last part, where the next delay counts from */
export const partsRun = (el: CanvasElement, a: ElementAnimation): number =>
  (partTimes(el, a) ?? []).slice(1).reduce((run, part) => run + part.delay, 0)
