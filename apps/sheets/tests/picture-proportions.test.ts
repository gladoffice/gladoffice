// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { inProportion } from '../src/renderer/workbook-visuals/editable-frame'

it("a picture's corner keeps its proportions", () => {
  const picture = { width: 200, height: 100 }
  // the side that changes more, for its size, leads
  expect(inProportion('se', 40, 5, picture)).toEqual({ dx: 40, dy: 20 })
  expect(inProportion('se', -10, 30, picture)).toEqual({ dx: 60, dy: 30 })
  expect(inProportion('nw', 0, 50, picture)).toEqual({ dx: 100, dy: 50 })
  expect(inProportion('ne', -100, 0, picture)).toEqual({ dx: -100, dy: 50 })
  // an edge moves alone, and past the opposite corner the smallest frame is left
  expect(inProportion('e', 40, 5, picture)).toEqual({ dx: 40, dy: 5 })
  const { dx, dy } = inProportion('se', -500, -500, picture)
  expect((200 + dx) / (100 + dy)).toBeCloseTo(2)
  expect(100 + dy).toBeGreaterThan(0)
})
