// SPDX-License-Identifier: Apache-2.0
// Context menus at the pointer and inside the window (docs/spec/scene3d.md, The editor › Menus).
import { describe, expect, it } from 'vitest'
import { menuPlace, placeMenu } from '../src/place'

const view = { width: 1440, height: 900 }
const size = { width: 200, height: 190 }

describe('context menu placement', () => {
  it('a context menu opens at the pointer inside a page that starts 64 px down', () => {
    expect(menuPlace({ x: 100, y: 150 }, size, { x: 0, y: 64 }, view)).toEqual({
      left: 100,
      top: 86,
    })
  })

  it('a context menu near the bottom or the right edge flips or moves inside the window', () => {
    // the timeline's key menu at y 749 in a 900 px window opens above the pointer
    expect(menuPlace({ x: 400, y: 749 }, size, { x: 0, y: 0 }, view)).toEqual({
      left: 400,
      top: 559,
    })
    expect(menuPlace({ x: 1400, y: 10 }, size, { x: 0, y: 0 }, view).left).toBe(1236)
    // taller than the room above and below: from the top margin
    expect(menuPlace({ x: 0, y: 100 }, { width: 200, height: 950 }, { x: 0, y: 0 }, view).top).toBe(
      4,
    )
  })

  it('placeMenu measures the containing block from the shown menu', () => {
    const panel = document.createElement('div')
    panel.getBoundingClientRect = () => ({ left: 0, top: 64, width: 200, height: 100 }) as DOMRect
    placeMenu(panel, { x: 30, y: 200 })
    expect([panel.style.left, panel.style.top]).toEqual(['30px', '136px'])
  })
})
