// SPDX-License-Identifier: Apache-2.0
// Ink load and depletion (docs/spec/image-editor.md, Brush engine › Ink).

/** depletion 1 leaves 1/e of the load after this many diameters */
const INK_SPAN = 14
/** below this much ink the brush is dry: its weaker hairs stop reaching the paper and its tone pales */
const DRY_BELOW = 0.75
/** the dryness gate's soft step, as a share of the dryness */
const DRY_SOFT = 0.15
/** the tone at full dryness, as a share of the colour's strength (the strongest hairs fade towards it) */
const EMPTY_TONE = 0.4

/** the dab distance, as a share of the size, that a flow is quoted for */
const FLOW_STEP = 0.25

/**
 * Each dab's share of the flow when dabs are `spacing` (a share of the size) apart, so that a
 * stretch of a quarter of the size lays `flow` (0–1) however close the dabs are: a bitmap tip
 * needs its dabs far closer than a round one, and its strokes must not come out darker.
 */
export function dabFlow(flow: number, spacing: number): number {
  return flow >= 1 ? 1 : 1 - Math.pow(1 - flow, spacing / FLOW_STEP)
}

/**
 * A pixel's coverage after a dab whose own coverage there is `target` (the tip, ink and paper
 * already in it): it moves `flow` of the way up to `target` and never past it, so flow builds
 * up over overlapping dabs while a bristle's gap stays a gap. At flow 1 it is the most any dab
 * gave, the rule of the brush before flow (src/paint.ts). The stroke's opacity scales the result.
 */
export function depositToward(coverage: number, target: number, flow: number): number {
  return target > coverage ? coverage + (target - coverage) * flow : coverage
}

/** the ink left after `distance` px with a dab `size` px wide, 0–1 (`load` and `depletion` 0–1) */
export function inkAt(distance: number, size: number, load: number, depletion: number): number {
  if (!depletion) return load
  return load * Math.exp((-depletion * distance) / (INK_SPAN * Math.max(1e-6, size)))
}

/**
 * What a tip mask value `mask` (0–1) deposits with `ink` left: once the ink is low the
 * weaker hairs stop first (the split-bristle mask's gaps open), and the tone pales with it.
 */
export function inkDeposit(mask: number, ink: number): number {
  const dryness = Math.max(0, 1 - ink / DRY_BELOW)
  const gate = dryness > 0 ? Math.min(1, Math.max(0, (mask - dryness) / (DRY_SOFT * dryness))) : 1
  return mask * gate * (1 - (1 - EMPTY_TONE) * dryness)
}
