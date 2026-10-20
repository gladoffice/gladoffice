// SPDX-License-Identifier: Apache-2.0
// Ordering templates by how well their layout fits a visual style's layout option
// (docs/spec/editors.md, Style panel and picker › Gallery style bar; stylepick.md §4.2
// Layout, template-semantics.md › Layout features).

/** a template's layout features (`loadLayoutFeatures`) */
export interface LayoutFeatures {
  density: number
  textDensity: number
  align: 'left' | 'center' | 'mixed'
  whitespace: number
  grid: number
  pictureShare: number
}

/** a style's layout option values */
export interface LayoutValues {
  density: 'sparse' | 'medium' | 'dense'
  align: 'left' | 'center' | 'mixed'
  whitespace: number
  grid: 'strict' | 'loose' | 'free'
  pictureShare: number
}

const DENSITY = { sparse: 1 / 6, medium: 1 / 2, dense: 5 / 6 }
const GRID = { free: 1 / 6, loose: 1 / 2, strict: 5 / 6 }

/** each value's percentile (0–1) among `values`, ties sharing the mean rank */
function percentiles(values: number[]): number[] {
  if (values.length < 2) return values.map(() => 0.5)
  const sorted = [...values].sort((a, b) => a - b)
  const rank = new Map<number, number>()
  for (let i = 0; i < sorted.length;) {
    let j = i
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[i]) j++
    rank.set(sorted[i]!, (i + j) / 2 / (sorted.length - 1))
    i = j + 1
  }
  return values.map((v) => rank.get(v)!)
}

const alignDistance = (a: LayoutValues['align'], b: LayoutValues['align']) =>
  a === b ? 0 : a === 'mixed' || b === 'mixed' ? 0.5 : 1

/**
 * Scores 0–1 (1 fits best) for templates' features against a layout option: density and
 * grid regularity as percentiles among `features` (the templates shown), white space and
 * picture share as they are, alignment 0, ½ (either mixed) or 1 apart; the score is 1
 * minus the weighted mean distance, grid weighing half.
 */
export function layoutFit(features: LayoutFeatures[], layout: LayoutValues): number[] {
  const density = percentiles(features.map((f) => f.density))
  const grid = percentiles(features.map((f) => f.grid))
  return features.map((f, i) => {
    const distance =
      Math.abs(density[i]! - DENSITY[layout.density]) +
      Math.abs(f.whitespace - layout.whitespace) +
      Math.abs(f.pictureShare - layout.pictureShare) +
      alignDistance(f.align, layout.align) +
      0.5 * Math.abs(grid[i]! - GRID[layout.grid])
    return 1 - distance / 4.5
  })
}

/**
 * `items` ordered by fit, best first; items without features keep their place after
 * those with them, and ties keep the given order.
 */
export function orderByLayoutFit<T>(
  items: T[],
  featuresOf: (item: T) => LayoutFeatures | undefined,
  layout: LayoutValues,
): T[] {
  const known = items.flatMap((item, index) => {
    const f = featuresOf(item)
    return f ? [{ item, index, f }] : []
  })
  const scores = layoutFit(
    known.map((k) => k.f),
    layout,
  )
  const ranked = known
    .map((k, i) => ({ ...k, score: scores[i]! }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((k) => k.item)
  const rest = items.filter((item) => !featuresOf(item))
  return [...ranked, ...rest]
}
