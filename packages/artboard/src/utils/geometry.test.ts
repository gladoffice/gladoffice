// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import { describe, expect, it } from 'vitest'
import {
  aabbOf,
  angleFrom,
  normalizeDeg,
  pageAbove,
  rectCorners,
  resizeRotatedRect,
  rotatePoint,
  unionRects,
} from './geometry'
import type { CanvasElement, Page } from '../types'

describe('rotatePoint', () => {
  it('rotates 90° clockwise around a center', () => {
    const p = rotatePoint({ x: 10, y: 0 }, { x: 0, y: 0 }, 90)
    expect(p.x).toBeCloseTo(0)
    expect(p.y).toBeCloseTo(10)
  })

  it('is reversible', () => {
    const p = rotatePoint({ x: 3, y: 7 }, { x: 5, y: 5 }, 33)
    const back = rotatePoint(p, { x: 5, y: 5 }, -33)
    expect(back.x).toBeCloseTo(3)
    expect(back.y).toBeCloseTo(7)
  })
})

describe('aabbOf', () => {
  it('returns the rect itself when unrotated', () => {
    const r = { x: 1, y: 2, width: 30, height: 40, rotation: 0 }
    expect(aabbOf(r)).toEqual({ x: 1, y: 2, width: 30, height: 40 })
  })

  it('expands for a 45° square', () => {
    const r = { x: 0, y: 0, width: 100, height: 100, rotation: 45 }
    const box = aabbOf(r)
    const diag = 100 * Math.SQRT2
    expect(box.width).toBeCloseTo(diag, 5)
    expect(box.height).toBeCloseTo(diag, 5)
    // still centered on the same point
    expect(box.x + box.width / 2).toBeCloseTo(50)
    expect(box.y + box.height / 2).toBeCloseTo(50)
  })
})

describe('resizeRotatedRect', () => {
  it('keeps the opposite corner anchored (unrotated)', () => {
    const start = { x: 10, y: 10, width: 100, height: 50, rotation: 0 }
    const next = resizeRotatedRect(start, 'se', { x: 160, y: 90 })
    expect(next.x).toBe(10)
    expect(next.y).toBe(10)
    expect(next.width).toBe(150)
    expect(next.height).toBe(80)
  })

  it('a resize about the centre keeps the centre, also turned', () => {
    const start = { x: 10, y: 10, width: 100, height: 50, rotation: 0 }
    // centre (60, 35): the se corner dragged to (130, 50) doubles both halves' reach
    expect(resizeRotatedRect(start, 'se', { x: 130, y: 50 }, { fromCenter: true })).toEqual({
      x: -10,
      y: 20,
      width: 140,
      height: 30,
    })
    // with proportions kept the centre stays too
    const kept = resizeRotatedRect(
      start,
      'se',
      { x: 160, y: 60 },
      { fromCenter: true, keepAspect: true },
    )
    expect(kept.x + kept.width / 2).toBeCloseTo(60)
    expect(kept.y + kept.height / 2).toBeCloseTo(35)
    expect(kept.width / kept.height).toBeCloseTo(2)
    const turned = { ...start, rotation: 30 }
    const r = resizeRotatedRect(turned, 'e', { x: 140, y: 80 }, { fromCenter: true })
    expect(r.x + r.width / 2).toBeCloseTo(60)
    expect(r.y + r.height / 2).toBeCloseTo(35)
  })

  it('keeps the anchor fixed in page space when rotated', () => {
    const start = { x: 100, y: 100, width: 80, height: 60, rotation: 30 }
    const anchorBefore = rectCorners(start)[0] // nw corner in page space (anchor for se drag)
    const next = resizeRotatedRect(start, 'se', { x: 260, y: 240 })
    const anchorAfter = rectCorners({ ...next, rotation: 30 })[0]
    expect(anchorAfter.x).toBeCloseTo(anchorBefore.x, 4)
    expect(anchorAfter.y).toBeCloseTo(anchorBefore.y, 4)
  })

  it('preserves aspect when requested', () => {
    const start = { x: 0, y: 0, width: 200, height: 100, rotation: 0 }
    const next = resizeRotatedRect(start, 'se', { x: 300, y: 110 }, { keepAspect: true })
    expect(next.width / next.height).toBeCloseTo(2)
  })

  it('enforces minimum size', () => {
    const start = { x: 0, y: 0, width: 100, height: 100, rotation: 0 }
    const next = resizeRotatedRect(start, 'se', { x: -500, y: -500 })
    expect(next.width).toBeGreaterThanOrEqual(4)
    expect(next.height).toBeGreaterThanOrEqual(4)
  })
})

describe('angleFrom / normalizeDeg', () => {
  it('0° points up, clockwise positive', () => {
    expect(angleFrom({ x: 0, y: 0 }, { x: 0, y: -10 })).toBeCloseTo(0)
    expect(angleFrom({ x: 0, y: 0 }, { x: 10, y: 0 })).toBeCloseTo(90)
    expect(angleFrom({ x: 0, y: 0 }, { x: 0, y: 10 })).toBeCloseTo(180)
  })

  it('normalizes negatives', () => {
    expect(normalizeDeg(-90)).toBe(270)
    expect(normalizeDeg(725)).toBe(5)
  })
})

describe('unionRects', () => {
  it('wraps all rects', () => {
    const u = unionRects([
      { x: 0, y: 0, width: 10, height: 10 },
      { x: 50, y: 20, width: 10, height: 5 },
    ])
    expect(u).toEqual({ x: 0, y: 0, width: 60, height: 25 })
  })
})

describe('pageAbove', () => {
  const el = (id: string, y: number, rotation = 0) =>
    ({ id, type: 'shape', x: 0, y, width: 400, height: 100, rotation, opacity: 1 }) as CanvasElement
  const page = (elements: CanvasElement[]) => ({ id: 'p', background: '#fff', elements }) as Page

  it('a thumbnail leaves out the sections below its first screen', () => {
    const p = page([el('top', 0), el('edge', 950), el('below', 1200)])
    expect(pageAbove(p, 900).elements.map((e) => e.id)).toEqual(['top', 'edge'])
  })

  it('looks into groups, keeping the lists that lose nothing', () => {
    const inner = [el('a', 0), el('b', 2000)]
    const kept = [el('c', 0)]
    const g = {
      ...el('g', 100),
      type: 'group',
      height: 3000,
      children: inner,
    } as unknown as CanvasElement
    const h = { ...el('h', 0), type: 'group', children: kept } as unknown as CanvasElement
    const out = pageAbove(page([g, h]), 900)
    const [g2, h2] = out.elements as { children: CanvasElement[] }[]
    expect(g2!.children.map((e) => e.id)).toEqual(['a'])
    expect(h2).toBe(h)
  })

  it('keeps a turned element whose corner reaches into the screen, and the page when all show', () => {
    const p = page([el('turned', 1060, 45), el('top', 0)])
    expect(pageAbove(p, 900).elements.map((e) => e.id)).toEqual(['turned', 'top'])
    expect(pageAbove(p, 900)).toBe(p)
  })
})
