// SPDX-License-Identifier: Apache-2.0
// Effects that play on the parts of a chart (docs/spec/motion.md, 9.10): the marks of each
// category and the rest (lines, areas, pie wedges), which the chart SVG draws in groups
// keyed `data-para-index` (pptx-artboard chartSvg). Their schedule within the effect.
import type { CanvasElement, ElementAnimation } from '../types'

/** the effects that play on a chart's parts */
export const PART_EFFECTS: ReadonlySet<string> = new Set(['chart-grow', 'bar-race'])

/** the earlier periods of a bar race: one list of values per period, in category order */
export function racePeriods(spec: unknown): number[][] {
  if (typeof spec !== 'string' || !spec.trim()) return []
  return spec.split(';').map((p) => p.split(',').map((v) => Number(v.trim()) || 0))
}

export interface PartTime {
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
  // a line draws from the left: each point pops as it passes
  const gap = n > 1 ? Math.round((a.duration * 0.9) / (n - 1)) : 0
  return [
    rest,
    ...Array.from({ length: n }, (_, i) => ({ index: i, delay: i ? gap : 0, duration: 300 })),
  ]
}
