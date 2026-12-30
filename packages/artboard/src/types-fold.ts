// SPDX-License-Identifier: Apache-2.0

export const FOLD_TYPES = ['half', 'roll', 'z', 'gate', 'accordion', 'cross'] as const
export type FoldType = (typeof FOLD_TYPES)[number]

/** how a design's page is folded as one side of a leaflet (docs/spec/leaflets.md, Model) */
export interface PageFold {
  type: FoldType
  /** the fold lines run across the page; absent: down it */
  direction?: 'horizontal'
  /** the panels' widths in proportion, as on the outside; absent: the type's own */
  panels?: number[]
  /** the sheet's other side; absent: the outside, which has the cover */
  side?: 'inside'
}
