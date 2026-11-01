// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { dropTarget, type FlowBox, type FlowSpec } from './flowDrag'

const box = (id: string, x: number, y: number, width = 100, height = 50): FlowBox => ({
  id,
  x,
  y,
  width,
  height,
})

describe('dropTarget', () => {
  // a column: three children 50 tall with a gap of 20, in a content box at (10, 10)
  const col: FlowSpec = {
    direction: 'column',
    gap: 20,
    content: { x: 10, y: 10, width: 300, height: 190 },
  }
  const stack = [box('a', 10, 10), box('b', 10, 80), box('c', 10, 150)]

  it("a column's insertion line sits in the gap between the children the pointer falls between", () => {
    const t = dropTarget(stack, col, { x: 50, y: 120 })
    expect(t.index).toBe(2)
    expect(t.line).toEqual({ x1: 10, y1: 140, x2: 310, y2: 140 })
    expect(dropTarget(stack, col, { x: 50, y: 40 }).index).toBe(1)
  })

  it("a row's insertion line spans the row's height", () => {
    const row: FlowSpec = {
      direction: 'row',
      gap: 10,
      content: { x: 0, y: 0, width: 400, height: 80 },
    }
    const kids = [box('a', 0, 0, 100, 80), box('b', 110, 10, 100, 50), box('c', 220, 0, 100, 60)]
    const t = dropTarget(kids, row, { x: 150, y: 30 })
    expect(t.index).toBe(1)
    expect(t.line).toEqual({ x1: 105, y1: 0, x2: 105, y2: 80 })
  })

  it('a wrapping row picks the line under the pointer', () => {
    const row: FlowSpec = {
      direction: 'row',
      wrap: true,
      gap: 10,
      content: { x: 0, y: 0, width: 230, height: 110 },
    }
    // two lines: a, b on top; c, d below
    const kids = [box('a', 0, 0), box('b', 110, 0), box('c', 0, 60), box('d', 110, 60)]
    const t = dropTarget(kids, row, { x: 120, y: 90 })
    expect(t.index).toBe(3)
    expect(t.line).toEqual({ x1: 105, y1: 60, x2: 105, y2: 110 })
    // below every line: the last line
    expect(dropTarget(kids, row, { x: 300, y: 500 }).index).toBe(4)
    // the end of the first line
    const end = dropTarget(kids, row, { x: 220, y: 20 })
    expect(end.index).toBe(2)
    expect(end.line.x1).toBe(215)
  })

  it('a right-to-left row counts from the right', () => {
    const row: FlowSpec = {
      direction: 'row',
      rtl: true,
      gap: 10,
      content: { x: 0, y: 0, width: 330, height: 50 },
    }
    // flow order a, b, c drawn from the right
    const kids = [box('a', 230, 0), box('b', 120, 0), box('c', 10, 0)]
    const t = dropTarget(kids, row, { x: 200, y: 20 })
    expect(t.index).toBe(1)
    expect(t.line.x1).toBe(225)
    expect(dropTarget(kids, row, { x: 400, y: 20 }).index).toBe(0)
  })

  it('hidden, absolute and dragged children are skipped', () => {
    // the caller leaves out hidden and absolute children; the dragged one is skipped here
    const t = dropTarget(stack, col, { x: 50, y: 200 }, 'b')
    expect(t.index).toBe(2)
    expect(dropTarget(stack, col, { x: 50, y: 100 }, 'a').index).toBe(0)
  })

  it('before the first and after the last child the line sits half a gap outside', () => {
    expect(dropTarget(stack, col, { x: 50, y: 0 }).line.y1).toBe(0)
    expect(dropTarget(stack, col, { x: 50, y: 300 }).line.y1).toBe(210)
    const tight: FlowSpec = { ...col, gap: 0 }
    expect(dropTarget(stack, tight, { x: 50, y: 0 }).line.y1).toBe(8)
    // nothing else in the flow: the content's start
    expect(dropTarget([box('a', 10, 10)], col, { x: 0, y: 0 }, 'a')).toEqual({
      index: 0,
      line: { x1: 10, y1: 10, x2: 310, y2: 10 },
    })
  })
})
