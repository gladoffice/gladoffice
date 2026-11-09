// SPDX-License-Identifier: Apache-2.0
// The status bar's zoom slider (docs/spec/editors.md, Status bar zoom group).
import { expect, it } from 'vitest'
import { MAX_ZOOM, MIN_ZOOM } from '../store/editorStore.svelte'
import { positionToZoom, zoomToPosition } from './zoomSlider'

it('the slider maps min..100 % to the left half and 100 %..max to the right half', () => {
  expect(zoomToPosition(MIN_ZOOM)).toBe(0)
  expect(zoomToPosition(1)).toBe(0.5)
  expect(zoomToPosition(MAX_ZOOM)).toBe(1)
  // out of range clamps to the ends
  expect(zoomToPosition(0.05)).toBe(0)
  expect(zoomToPosition(9)).toBe(1)
  // linear within each half
  expect(zoomToPosition((MIN_ZOOM + 1) / 2)).toBeCloseTo(0.25)
  expect(zoomToPosition((1 + MAX_ZOOM) / 2)).toBeCloseTo(0.75)
  expect(positionToZoom(0)).toBe(MIN_ZOOM)
  expect(positionToZoom(1)).toBe(MAX_ZOOM)
  expect(positionToZoom(0.25)).toBeCloseTo(0.55)
  expect(positionToZoom(0.75)).toBeCloseTo(3)
  // near the centre tick snaps to 100 %
  expect(positionToZoom(0.48)).toBe(1)
  expect(positionToZoom(0.535)).toBe(1)
  expect(positionToZoom(0.45)).toBeLessThan(1)
  // whole percents
  expect(positionToZoom(0.3) * 100).toBe(Math.round(positionToZoom(0.3) * 100))
})
