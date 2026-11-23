// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The brush cursor (docs/spec/image-editor.md, Tools › Brush cursor).
import { describe, expect, it } from 'vitest'
import { brushCursor, CURSOR_LIMIT, moveRing } from '../src/editor/brush-cursor'

/** the SVG and hotspot of a cursor value */
function parse(cursor: string) {
  const m = /^url\("data:image\/svg\+xml,(.*)"\) (\d+) (\d+), crosshair$/.exec(cursor)!
  return { svg: decodeURIComponent(m[1]!), x: Number(m[2]), y: Number(m[3]) }
}

describe('brush cursor', () => {
  it("the cursor is an SVG circle the brush's size times the zoom, its hotspot in the middle", () => {
    // a 20 px brush at 200 %: 40 px on screen
    const { svg, x, y } = parse(brushCursor(20 * 2)!)
    expect(svg).toContain('width="44"')
    expect(x).toBe(22)
    expect(y).toBe(22)
    expect(svg).toMatch(/r="20\.5"/)
  })

  it('the ring is a dark circle inside a light one', () => {
    const { svg } = parse(brushCursor(30)!)
    const circles = [...svg.matchAll(/<circle [^>]*r="([\d.]+)"[^>]*stroke="(#[0-9a-f]+)"/g)].map((m) => [Number(m[1]), m[2]])
    expect(circles).toEqual([
      [15.5, '#fff'],
      [14.5, '#000'],
    ])
  })

  it('a circle larger than the cursor limit leaves the cursor to the outline element', () => {
    expect(brushCursor(CURSOR_LIMIT - 4)).not.toBeNull()
    expect(brushCursor(CURSOR_LIMIT)).toBeNull()
    const el = document.createElement('div')
    moveRing(el, 300, 200, 200)
    expect(el.style.transform).toBe('translate(198px, 98px)')
  })

  it('a tiny brush gets a crosshair with its circle', () => {
    const { svg, x } = parse(brushCursor(3)!)
    expect(svg).toContain('M10.5 1v6')
    expect(svg).toMatch(/<circle [^>]*r="2"/)
    expect(x).toBe(10)
  })
})
