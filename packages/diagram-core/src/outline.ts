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
  triangle: [
    [0.5, 0],
    [1, 1],
    [0, 1],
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

/** A curved line, level at both ends, as the filled band it paints; any other shape as it is. */
export function curveAsBand<S extends Partial<DrawnShape>>(s: S & { flipV?: boolean }): S {
  const { prst, xPx = 0, yPx = 0, wPx: w = 0, hPx: h = 0, lnWPx: line = 1, lnHex } = s
  if (prst !== 'curvedConnector3' || !w || !h || !lnHex) return s
  const height = h + line
  const back = !!s.flipH !== !!s.flipV
  const sides: [number, number][][] = [[], []]
  for (let i = 0; i <= 16; i++) {
    const t = i / 16
    const x = w * (1.5 * t * (1 - t) + t ** 3)
    const y = h * t * t * (3 - 2 * t) + line / 2
    const [dx, dy] = [w * (1.5 - 3 * t + 3 * t * t), h * 6 * t * (1 - t)]
    const off = line / 2 / Math.hypot(dx, dy)
    for (const [side, by] of [off, -off].entries()) {
      const fx = (x + dy * by) / w
      sides[side]!.push([back ? 1 - fx : fx, (y - dx * by) / height])
    }
  }
  return {
    ...s,
    xPx,
    yPx: yPx - line / 2,
    hPx: height,
    points: [...sides[0]!, ...sides[1]!.reverse()],
    fillHex: lnHex,
    lnHex: undefined,
    flipH: undefined,
  }
}

/** a drawn shape's outline as a polygon (fractions of its box), when a box cannot draw it */
export const shapeOutline = (
  s: Pick<DrawnShape, 'points' | 'prst'>,
): [number, number][] | undefined => s.points ?? (s.prst ? PRESET_OUTLINES[s.prst] : undefined)
