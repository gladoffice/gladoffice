// SPDX-License-Identifier: Apache-2.0
/**
 * Layout options rank templates; they never move elements (docs/spec/stylepick.md 4.2).
 * Template features come from the template build (template-semantics.md › Layout features).
 */

export interface LayoutFeatures {
  /** elements per 1,000 × 1,000 px */
  density: number
  /** text characters per 1,000 × 1,000 px */
  textDensity: number
  align: 'left' | 'center' | 'mixed'
  whitespace: number
  grid: number
  pictureShare: number
}

export interface LayoutValues {
  density: 'sparse' | 'medium' | 'dense'
  align: 'left' | 'center' | 'mixed'
  /** 0–1, how much empty space the option wants */
  whitespace: number
  grid: 'strict' | 'loose' | 'free'
  /** 0–1, how much of the page pictures take */
  pictureShare: number
}

// P10 and P90 over all templates (2026-10-21); values outside clamp to 0 or 1.
const CAL = {
  density: [3.93, 57.1],
  textDensity: [52.3, 852],
  whitespace: [0.251, 0.636],
  grid: [0.258, 0.551],
  pictureShare: [0.057, 1],
} as const
const clamp = (n: number) => Math.min(1, Math.max(0, n))
// density spreads over an order of magnitude: compare on a log scale
const logNorm = (v: number, [lo, hi]: readonly [number, number]) =>
  clamp((Math.log(Math.max(v, lo / 10)) - Math.log(lo)) / (Math.log(hi) - Math.log(lo)))
const linNorm = (v: number, [lo, hi]: readonly [number, number]) => clamp((v - lo) / (hi - lo))

const DENSITY = { sparse: 0.15, medium: 0.5, dense: 0.85 }
const GRID = { strict: 0.85, loose: 0.5, free: 0.15 }
const WEIGHTS = { density: 0.25, whitespace: 0.25, grid: 0.15, pictureShare: 0.2, align: 0.15 }

/** How well a template's features fit a layout option, 0–1. */
export function layoutScore(f: LayoutFeatures, v: LayoutValues): number {
  const density = (logNorm(f.density, CAL.density) + logNorm(f.textDensity, CAL.textDensity)) / 2
  const diffs = {
    density: Math.abs(density - DENSITY[v.density]),
    whitespace: Math.abs(linNorm(f.whitespace, CAL.whitespace) - v.whitespace),
    grid: Math.abs(linNorm(f.grid, CAL.grid) - GRID[v.grid]),
    pictureShare: Math.abs(linNorm(f.pictureShare, CAL.pictureShare) - v.pictureShare),
    align: f.align === v.align ? 0 : f.align === 'mixed' || v.align === 'mixed' ? 0.5 : 1,
  }
  const miss = (Object.keys(WEIGHTS) as (keyof typeof WEIGHTS)[]).reduce(
    (sum, k) => sum + WEIGHTS[k] * diffs[k],
    0,
  )
  return clamp(1 - miss)
}
