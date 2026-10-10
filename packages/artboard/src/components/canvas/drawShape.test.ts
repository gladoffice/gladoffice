// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { clickedBox, drawnBox } from './drawShape'

describe('drawing a shape', () => {
  it('a drag gives the box between the two points, in any direction', () => {
    expect(drawnBox({ x: 100, y: 50 }, { x: 300, y: 150 }, false)).toEqual({
      x: 100,
      y: 50,
      width: 200,
      height: 100,
    })
    expect(drawnBox({ x: 300, y: 150 }, { x: 100, y: 50 }, false)).toEqual({
      x: 100,
      y: 50,
      width: 200,
      height: 100,
    })
  })

  it('Shift keeps the sides equal, growing toward the drag', () => {
    expect(drawnBox({ x: 100, y: 100 }, { x: 160, y: 300 }, true)).toEqual({
      x: 100,
      y: 100,
      width: 200,
      height: 200,
    })
    expect(drawnBox({ x: 100, y: 100 }, { x: 40, y: 80 }, true)).toEqual({
      x: 40,
      y: 40,
      width: 60,
      height: 60,
    })
  })

  it('a click places the default size at the click', () => {
    expect(clickedBox({ x: 10.4, y: 20.6 }, 288)).toEqual({ x: 10, y: 21, width: 288, height: 288 })
  })
})
