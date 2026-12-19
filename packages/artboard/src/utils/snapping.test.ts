// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import { describe, expect, it } from 'vitest'
import { collectSnapCandidates, snapRect } from './snapping'
import { createPage, createShape } from './factory'

describe('snapping', () => {
  it('snaps to the page center', () => {
    const page = createPage()
    const candidates = collectSnapCandidates(page, 1000, 800, new Set())
    // box center at 497 → should snap dx=3 to center 500
    const r = { x: 447, y: 100, width: 100, height: 50 }
    const snap = snapRect(r, candidates, 6)
    expect(snap.dx).toBe(3)
    expect(snap.lines.some((l) => l.orientation === 'v' && l.position === 500)).toBe(true)
  })

  it('snaps to a sibling edge and excludes the moving element', () => {
    const page = createPage()
    const sib = createShape({ x: 200, y: 0, width: 100, height: 100 })
    const moving = createShape({ x: 304, y: 300, width: 50, height: 50 })
    page.elements.push(sib, moving)
    const candidates = collectSnapCandidates(page, 1000, 800, new Set([moving.id]))
    // moving left edge 304 → sibling right edge 300
    const snap = snapRect({ x: 304, y: 300, width: 50, height: 50 }, candidates, 6)
    expect(snap.dx).toBe(-4)
  })

  it('guides drag, snap and drag off: shown guides are snap lines', () => {
    const page = createPage()
    const c = collectSnapCandidates(page, 1000, 800, new Set(), [
      { orient: 'v', pos: 250 },
      { orient: 'h', pos: 610 },
    ])
    const snap = snapRect({ x: 253, y: 498, width: 100, height: 110 }, c, 6)
    expect([snap.dx, snap.dy]).toEqual([-3, 2])
  })

  it('does not snap outside the threshold', () => {
    const page = createPage()
    const candidates = collectSnapCandidates(page, 1000, 800, new Set())
    const snap = snapRect({ x: 312, y: 311, width: 17, height: 13 }, candidates, 5)
    expect(snap.dx).toBe(0)
    expect(snap.dy).toBe(0)
    expect(snap.lines).toHaveLength(0)
  })
})

describe('equal spacing', () => {
  it('snaps a box to the midpoint between two neighbours in its row', () => {
    const page = createPage()
    page.elements.push(
      createShape({ x: 0, y: 0, width: 100, height: 100 }),
      createShape({ x: 400, y: 0, width: 100, height: 100 }),
    )
    const c = collectSnapCandidates(page, 5000, 5000, new Set())
    // equal gaps: box x = 200 (gaps 100 / 100); drop it at 203
    const snap = snapRect({ x: 203, y: 20, width: 100, height: 50 }, { ...c, v: [], h: [] }, 6)
    expect(snap.dx).toBe(-3)
    expect(snap.lines.filter((l) => l.kind === 'gap')).toHaveLength(2)
  })

  it('repeats an existing gap after the last box', () => {
    const page = createPage()
    page.elements.push(
      createShape({ x: 0, y: 0, width: 100, height: 100 }),
      createShape({ x: 150, y: 0, width: 100, height: 100 }),
    )
    const c = collectSnapCandidates(page, 5000, 5000, new Set())
    const snap = snapRect({ x: 297, y: 0, width: 100, height: 100 }, { ...c, v: [], h: [] }, 6)
    expect(snap.dx).toBe(3) // 250 + 50 gap = 300
  })
})
