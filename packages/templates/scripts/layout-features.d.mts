// SPDX-License-Identifier: MIT
// Types for layout-features.mjs (plain JavaScript, run by Node and bundled by the shell).

export type LayoutAlign = 'left' | 'center' | 'mixed'

/** A template's layout features (docs/spec/template-semantics.md, Layout features) */
export interface LayoutFeatures {
  /** elements per 1,000 × 1,000 px of page area */
  density: number
  /** visible text characters per 1,000 × 1,000 px of page area */
  textDensity: number
  /** where the text sits: `left` is the start side (right in right-to-left text) */
  align: LayoutAlign
  /** uncovered share of the page, 0–1 */
  whitespace: number
  /** how regularly element edges share lines, 0–1 */
  grid: number
  /** share of the page covered by pictures, 0–1 */
  pictureShare: number
}

/**
 * A row of `layout/<category>.json`: `[density, textDensity, align, whitespace, grid,
 * pictureShare]`, `align` coded by its index in `ALIGNS`.
 */
export type LayoutFeaturesRow = [number, number, number, number, number, number]

export const ALIGNS: LayoutAlign[]

export function layoutFeatures(
  template: { width: number; height: number; pages: unknown[] },
  options?: { kindOf?: (name: string) => string | undefined },
): LayoutFeatures

export function encodeLayoutFeatures(features: LayoutFeatures): LayoutFeaturesRow

export function decodeLayoutFeatures(row: LayoutFeaturesRow | number[]): LayoutFeatures
