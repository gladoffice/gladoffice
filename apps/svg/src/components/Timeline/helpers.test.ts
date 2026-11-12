// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  getTimelineTickSpacing,
  snapKeyframeDelta,
} from './helpers'
import { calculatePasteTimes } from '../../store/timeline-commands'

describe('timeline helpers', () => {
  it('uses finer ruler ticks as the timeline zoom increases', () => {
    const far = getTimelineTickSpacing(50)
    const close = getTimelineTickSpacing(500)
    expect(close.majorMs).toBeLessThan(far.majorMs)
    expect(close.minorMs).toBeLessThan(close.majorMs)
    expect((close.minorMs / 1000) * 500).toBeGreaterThanOrEqual(10)
  })

  it('snaps retiming to the frame grid and nearby keyframes', () => {
    const frameSnapped = snapKeyframeDelta([100], 21, 25, [], 8)
    expect(frameSnapped).toBe(20)

    const keyframeSnapped = snapKeyframeDelta([100], 47, 25, [150], 8)
    expect(keyframeSnapped).toBe(50)
    expect(snapKeyframeDelta([100], 47, 25, [170], 8)).toBe(60)
  })

  it('places the earliest copied keyframe at the playhead and preserves offsets', () => {
    expect(calculatePasteTimes([400, 100, 250], 1000)).toEqual([1300, 1000, 1150])
    expect(calculatePasteTimes([], 1000)).toEqual([])
  })
})
