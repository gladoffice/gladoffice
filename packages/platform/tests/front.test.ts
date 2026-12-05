// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { createFront, whileFront } from '../src/front'

describe('front signal (docs/spec/shell.md, Background tabs rest)', () => {
  it('a front signal reports each change once', () => {
    const front = createFront(true)
    const seen = vi.fn()
    const unwatch = front.signal.watch(seen)
    front.set(true)
    front.set(false)
    front.set(false)
    front.set(true)
    expect(seen.mock.calls).toEqual([[false], [true]])
    expect(front.signal.front).toBe(true)
    unwatch()
    front.set(false)
    expect(seen).toHaveBeenCalledTimes(2)
    expect(front.signal.front).toBe(false)
  })

  it('whileFront runs a task only while the tab is in front', () => {
    const front = createFront(false)
    const stop = vi.fn()
    const start = vi.fn(() => stop)
    const release = whileFront(front.signal, start)
    expect(start).not.toHaveBeenCalled()
    front.set(true)
    expect(start).toHaveBeenCalledTimes(1)
    front.set(false)
    expect(stop).toHaveBeenCalledTimes(1)
    front.set(true)
    release()
    expect(stop).toHaveBeenCalledTimes(2)
    front.set(false)
    front.set(true)
    expect(start).toHaveBeenCalledTimes(2)
  })

  it('whileFront without a signal runs the task at once, as an editor in front', () => {
    const stop = vi.fn()
    const release = whileFront(undefined, () => stop)
    release()
    expect(stop).toHaveBeenCalledTimes(1)
  })
})
