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

  it('each idle slice draws one element after another while the next fits in the idle period, at least one, and the last draws all', () => {
    let now = 0
    const drawn: number[] = []
    // the fifth element costs 30 ms, every other 2 ms
    const step = sliceDrawer(
      () => 30,
      (n) => {
        drawn.push(n)
        now += n === 5 ? 30 : 2
      },
      () => now,
    )
    const deadline = (left: number) => ({ didTimeout: false, timeRemaining: () => left - now })
    // a 50 ms idle period, used whole: one after another, until the costly fifth uses it up
    expect(step(deadline(50) as IdleDeadline)).toBe(true)
    expect(drawn).toEqual([1, 2, 3, 4, 5])
    // the next period: 2 ms each while the next one fits (24 of them in 50 ms)
    now = 0
    expect(step(deadline(50) as IdleDeadline)).toBe(true)
    expect(drawn.slice(5)).toEqual(Array.from({ length: 24 }, (_, i) => 6 + i))
    // a short idle period: the one element it has room for
    now = 0
    expect(step(deadline(1) as IdleDeadline)).toBe(false)
    expect(drawn.slice(29)).toEqual([30, Infinity])
  })

  it('a slice after the idle timeout, or without idle callbacks, draws for at most 8 ms', () => {
    let now = 0
    const drawn: number[] = []
    const step = sliceDrawer(
      () => 20,
      (n) => {
        drawn.push(n)
        now += 1
      },
      () => now,
    )
    expect(step({ didTimeout: true, timeRemaining: () => 0 } as IdleDeadline)).toBe(true)
    expect(drawn).toEqual([1, 2, 3, 4, 5, 6, 7])
    now = 0
    expect(step()).toBe(true)
    expect(drawn.slice(7)).toEqual([8, 9, 10, 11, 12, 13, 14])
  })
})
