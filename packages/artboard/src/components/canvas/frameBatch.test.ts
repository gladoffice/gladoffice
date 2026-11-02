// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import { batcher, nextFrame, whenIdle, whenIdleSlices } from './frameBatch'

describe('frame batching (docs/spec/editors.md, Canvas performance)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('heights reported in one task are written once, the last value of each box kept', async () => {
    const writes: [string, number][][] = []
    const report = batcher<number>((m) => writes.push([...m]))
    report('a', 10)
    report('b', 20)
    report('a', 12)
    expect(writes).toEqual([])
    await Promise.resolve()
    expect(writes).toEqual([
      [
        ['a', 12],
        ['b', 20],
      ],
    ])
    report('c', 1)
    await Promise.resolve()
    expect(writes).toHaveLength(2)
  })

  it('every box measures in one frame callback; a cancelled one does not', () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f))
    const ran: string[] = []
    nextFrame(() => ran.push('a'))
    const cancel = nextFrame(() => ran.push('b'))
    nextFrame(() => ran.push('c'))
    cancel()
    expect(frames).toHaveLength(1)
    frames[0]!(0)
    expect(ran).toEqual(['a', 'c'])
  })

  it('idle work runs one function per idle period, in order, skipping a cancelled one', () => {
    const slots: (() => void)[] = []
    vi.stubGlobal('requestIdleCallback', (f: () => void) => slots.push(f))
    const ran: string[] = []
    whenIdle(() => ran.push('a'))
    const cancel = whenIdle(() => ran.push('b'))
    whenIdle(() => ran.push('c'))
    cancel()
    expect(slots).toHaveLength(1)
    slots.shift()!()
    expect(ran).toEqual(['a'])
    slots.shift()!()
    expect(ran).toEqual(['a', 'c'])
    expect(slots).toHaveLength(0)
  })

  it('sliced idle work goes on in the next idle periods before the work queued after it', () => {
    const slots: (() => void)[] = []
    vi.stubGlobal('requestIdleCallback', (f: () => void) => slots.push(f))
    const ran: string[] = []
    let left = 3
    whenIdleSlices(() => {
      ran.push(`slice ${left}`)
      return --left > 0
    })
    whenIdle(() => ran.push('after'))
    while (slots.length) slots.shift()!()
    expect(ran).toEqual(['slice 3', 'slice 2', 'slice 1', 'after'])
  })
})
