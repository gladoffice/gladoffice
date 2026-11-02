// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { CanvasElement } from '../../types'
import { createShape } from '../../utils/factory'
import { countElements, firstElements, sliceDrawer } from './slices'

const shape = (id: string) => createShape({ id })
const group = (id: string, children: CanvasElement[]) =>
  ({ ...createShape({ id }), type: 'group', children }) as unknown as CanvasElement

describe('thumbnails drawn in slices (docs/spec/editors.md, Canvas performance)', () => {
  it('a page is drawn a few elements at a time, a group before its children, the same objects once whole', () => {
    const inner = [shape('b'), shape('c')]
    const els = [shape('a'), group('g', inner), shape('d')]
    expect(countElements(els)).toBe(5)
    expect(firstElements(els, 0)).toEqual([])
    const three = firstElements(els, 3)
    expect(three[0]).toBe(els[0])
    expect(three[1]).not.toBe(els[1])
    expect((three[1] as { children: CanvasElement[] }).children.map((e) => e.id)).toEqual(['b'])
    const four = firstElements(els, 4)
    // the group is whole: its own object, not a copy
    expect(four).toEqual([els[0], els[1]])
    expect(four[1]).toBe(els[1])
    expect(firstElements(els, 5)).toBe(els)
    expect(firstElements(els, Infinity)).toBe(els)
  })

  it('each idle slice draws one element after another while the next fits in its time, at least one, and the last draws all', () => {
    let now = 0
    const drawn: number[] = []
    // the fifth element costs 5 ms, every other 1 ms
    const step = sliceDrawer(
      () => 12,
      (n) => {
        drawn.push(n)
        now += n === 5 ? 5 : 1
      },
      () => now,
    )
    const deadline = (left: number) => ({ didTimeout: false, timeRemaining: () => left - now })
    // an 8 ms slice: one after another, until the costly fifth uses it up
    expect(step(deadline(50) as IdleDeadline)).toBe(true)
    expect(drawn).toEqual([1, 2, 3, 4, 5])
    // a short idle period: the one element it has room for
    now = 0
    expect(step(deadline(2) as IdleDeadline)).toBe(true)
    expect(drawn.slice(5)).toEqual([6])
    now = 0
    while (step(deadline(50) as IdleDeadline)) now = 0
    expect(drawn.slice(6)).toEqual([7, 8, 9, 10, 11, 12, Infinity])
  })
})
