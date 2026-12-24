// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { cancelAllDrags, startDrag } from './drag'

describe('startDrag', () => {
  it('a drag cancelled before it moved still ends, so its gesture closes', () => {
    const onEnd = vi.fn()
    startDrag({ clientX: 0, clientY: 0 }, { onMove: () => {}, onEnd })
    cancelAllDrags()
    expect(onEnd).toHaveBeenCalledOnce()
    expect(onEnd.mock.calls[0]![0]).toBe(false)
  })

  it('a finger drags from 10 px, a mouse from 3; a drag without a threshold starts at once', () => {
    const starts = (pointerType: string, by: number, threshold?: number) => {
      const onMove = vi.fn()
      startDrag({ clientX: 0, clientY: 0, pointerType }, { onMove, threshold })
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: by }))
      cancelAllDrags()
      return onMove.mock.calls.length === 1
    }
    expect([starts('touch', 9), starts('touch', 9, 1), starts('touch', 10)]).toEqual([
      false,
      false,
      true,
    ])
    expect([starts('mouse', 2), starts('mouse', 3), starts('mouse', 1, 1)]).toEqual([
      false,
      true,
      true,
    ])
    expect(starts('touch', 1, 0)).toBe(true)
  })
})
