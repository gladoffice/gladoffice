// SPDX-License-Identifier: Apache-2.0
// The status bar's zoom slider (docs/spec/editors.md, Status bar zoom group).
import { expect, it } from 'vitest'
import { positionToZoom, zoomToPosition } from '../src/zoom-slider'

it('the slider maps min..100 % to the left half and 100 %..max to the right half', () => {
  for (const [min, max] of [
    [0.1, 5],
    [0.1, 8],
  ] as const) {
    expect(zoomToPosition(min, min, max)).toBe(0)
    expect(zoomToPosition(1, min, max)).toBe(0.5)
    expect(zoomToPosition(max, min, max)).toBe(1)
    // out of range clamps to the ends
    expect(zoomToPosition(0.05, min, max)).toBe(0)
    expect(zoomToPosition(max + 1, min, max)).toBe(1)
    // linear within each half
    expect(zoomToPosition((min + 1) / 2, min, max)).toBeCloseTo(0.25)
    expect(zoomToPosition((1 + max) / 2, min, max)).toBeCloseTo(0.75)
    expect(positionToZoom(0, min, max)).toBe(min)
    expect(positionToZoom(1, min, max)).toBe(max)
    expect(positionToZoom(0.25, min, max)).toBeCloseTo(0.55)
    expect(positionToZoom(0.75, min, max)).toBeCloseTo((1 + max) / 2)
    // near the centre tick snaps to 100 %
    expect(positionToZoom(0.48, min, max)).toBe(1)
    expect(positionToZoom(0.535, min, max)).toBe(1)
    expect(positionToZoom(0.45, min, max)).toBeLessThan(1)
    // whole percents
    const z = positionToZoom(0.3, min, max)
    expect(z * 100).toBe(Math.round(z * 100))
  }
})
