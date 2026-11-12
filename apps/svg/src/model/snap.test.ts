// SPDX-License-Identifier: Apache-2.0
// Snapping (docs/spec/svg-editor.md, Editing: Snapping).
import { describe, expect, it } from 'vitest'
import { snapBox, snapGuides, snapOffset, snapTargets } from './snap'

const other = { x: 300, y: 100, width: 100, height: 50 }
const targets = snapTargets([other], 800, 600)

describe('snapping', () => {
  it('an edge or centre within the threshold snaps to the nearest target', () => {
    // the moving box's left edge at 296 is 4 units from the other box's left (300)
    const moving = { x: 296, y: 400, width: 40, height: 40 }
    const snapped = snapBox(moving, targets, 6)
    expect(snapped.dx).toBe(4)
    // its top, middle and bottom (400, 420, 440) are far from every horizontal target
    expect(snapped.dy).toBe(0)
    // the nearer of two candidates wins: right edge 401 is 1 from 400
    expect(snapOffset([395, 401], targets.x, 6)).toBe(-1)
    // centres snap: a box centred at 398.5 snaps to the artboard centre 400
    expect(snapBox({ x: 378.5, y: 0, width: 40, height: 10 }, targets, 6).dx).toBe(1.5)
  })

  it('nothing snaps beyond the threshold', () => {
    const moving = { x: 150, y: 450, width: 40, height: 40 }
    expect(snapBox(moving, targets, 6)).toEqual({ dx: 0, dy: 0, guides: [] })
    expect(snapOffset([290], targets.x, 6)).toBeNull()
    // one axis can be left alone
    expect(snapBox({ x: 296, y: 0, width: 40, height: 40 }, targets, 6, { x: false }).dx).toBe(0)
  })

  it('a guide spans the shapes it lines up with', () => {
    // left edges at 300: the guide runs from the other box's top to the moving box's bottom
    const guides = snapGuides({ x: 300, y: 400, width: 40, height: 40 }, targets)
    expect(guides).toEqual([{ axis: 'x', position: 300, from: 100, to: 440 }])
    // a line on the artboard's edge runs along the whole side
    const atEdge = snapGuides({ x: 0, y: 200, width: 40, height: 40 }, targets)
    expect(atEdge).toEqual([{ axis: 'x', position: 0, from: 0, to: 600 }])
    // a box centred on the artboard shows both centre lines
    const centred = snapGuides({ x: 380, y: 280, width: 40, height: 40 }, targets)
    expect(centred).toEqual([
      { axis: 'x', position: 400, from: 0, to: 600 },
      { axis: 'y', position: 300, from: 0, to: 800 },
    ])
  })
})
