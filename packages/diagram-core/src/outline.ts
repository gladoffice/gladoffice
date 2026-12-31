// SPDX-License-Identifier: Apache-2.0
// The outlines of drawn shapes, apart from the layout engine: Docs draws an opened diagram with
// them and loads the engine on the first edit (docs/spec/smartart.md, Editing in Docs).
import type { DrawnShape } from './drawing'

/** outlines of the presets a box radius cannot draw, in fractions of the box */
const PRESET_OUTLINES: Record<string, [number, number][]> = {
  chevron: [
    [0, 0],
    [0.75, 0],
    [1, 0.5],
    [0.75, 1],
    [0, 1],
    [0.25, 0.5],
  ],
  homePlate: [
    [0, 0],
    [0.8, 0],
    [1, 0.5],
    [0.8, 1],
    [0, 1],
  ],
  flowChartDecision: [
    [0.5, 0],
    [1, 0.5],
    [0.5, 1],
    [0, 0.5],
  ],
  rightArrow: [
    [0, 0.25],
    [0.6, 0.25],
    [0.6, 0],
    [1, 0.5],
    [0.6, 1],
    [0.6, 0.75],
    [0, 0.75],
  ],
}

/** a drawn shape's outline as a polygon (fractions of its box), when a box cannot draw it */
export const shapeOutline = (
  s: Pick<DrawnShape, 'points' | 'prst'>,
): [number, number][] | undefined => s.points ?? (s.prst ? PRESET_OUTLINES[s.prst] : undefined)
