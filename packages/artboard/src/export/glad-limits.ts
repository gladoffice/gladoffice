// SPDX-License-Identifier: Apache-2.0
/**
 * The most a `.glad` file holds of a value: the reader drops or cuts what is past it, so the
 * published schema, the ops and the editor's fields all stop there (docs/spec/editors/design.md,
 * Resets are named).
 */
export const LIMITS = {
  chartCategories: 1000,
  chartSeries: 255,
  /** characters of a chart's title and names, and of a section's name */
  name: 500,
  /** px of a glow or soft edges */
  effect: 500,
  /** px of a text box's margins and column gap, and of a reflection's distance */
  gap: 2000,
  numberStart: 32767,
  pageHeight: 50_000,
} as const
