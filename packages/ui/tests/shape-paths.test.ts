// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { arrowHeadD, polygonPathD, round2, roundRectPathD } from '../src/shape-paths'
import { shapePreviewPath } from '../src/shape-library'

it.each([
  ['triangle', 'M 4.94 0 L 9.88 8.12 L 0 8.12 Z'],
  [
    'roundRect',
    'M 1.35 0 L 8.52 0 A 1.35 1.35 0 0 1 9.88 1.35 L 9.88 6.77 A 1.35 1.35 0 0 1 8.52 8.12 L 1.35 8.12 A 1.35 1.35 0 0 1 0 6.77 L 0 1.35 A 1.35 1.35 0 0 1 1.35 0 Z',
  ],
  [
    'lineArrowDouble',
    'M 0 8.12 L 9.88 0 M 8.76 3.12 L 9.88 0 L 6.6 0.49 M 1.11 5 L 0 8.12 L 3.28 7.63',
  ],
] as const)('draws the %s gallery preview with rounded coordinates', (preset, path) => {
  expect(shapePreviewPath(preset, 9.876, 8.123)).toBe(path)
})

it('writes closed outlines and open arrowheads in local coordinates', () => {
  expect(round2(-1.238)).toBe(-1.24)
  expect(polygonPathD([0, 1.236, -2, 3])).toBe('M 0 1.24 L -2 3 Z')
  expect(roundRectPathD(10, 6, 2)).toBe(
    'M 2 0 L 8 0 A 2 2 0 0 1 10 2 L 10 4 A 2 2 0 0 1 8 6 L 2 6 A 2 2 0 0 1 0 4 L 0 2 A 2 2 0 0 1 2 0 Z',
  )
  expect(arrowHeadD(0, 0, 10, 0, 2)).toBe('M 8 1.2 L 10 0 L 8 -1.2')
})
