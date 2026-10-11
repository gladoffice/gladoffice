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
})
