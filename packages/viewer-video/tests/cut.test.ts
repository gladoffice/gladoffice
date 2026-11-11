// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from 'vitest'
import { MIN_CUT, clampCut, markEnd, markStart, rangeOf } from '../src/cut'

describe('cut a part', () => {
  test('the cut range clamps to the video and keeps start before end', () => {
    // outside the video: clamped to it
    expect(clampCut({ start: -3, end: 99 }, 10)).toEqual({ start: 0, end: 10 })
    // reversed: put in order
    expect(clampCut({ start: 8, end: 2 }, 10)).toEqual({ start: 2, end: 8 })
    // empty: widened to the shortest part, inside the video
    const empty = clampCut({ start: 10, end: 10 }, 10)
    expect(empty.end).toBe(10)
    expect(empty.end - empty.start).toBeCloseTo(MIN_CUT)
    // a start mark after the end mark moves the end to the video's end
    expect(markStart({ start: 1, end: 4 }, 6, 10)).toEqual({ start: 6, end: 10 })
    // an end mark before the start mark moves the start to the video's start
    expect(markEnd({ start: 5, end: 9 }, 3, 10)).toEqual({ start: 0, end: 3 })
    // the first mark of either kind makes a part to the other end
    expect(markStart(null, 2, 10)).toEqual({ start: 2, end: 10 })
    expect(markEnd(null, 7, 10)).toEqual({ start: 0, end: 7 })
    // a start mark at the very end still leaves a part before it
    const atEnd = markStart(null, 10, 10)
    expect(atEnd.start).toBeLessThan(atEnd.end)
    expect(atEnd.end).toBe(10)
    // a video shorter than the shortest part is the whole video
    expect(clampCut({ start: 0, end: 0 }, 0.05)).toEqual({ start: 0, end: 0.05 })
  })

  test('without a part Save As writes the whole video', () => {
    expect(rangeOf(null, 12.5)).toEqual({ start: 0, end: 12.5 })
    expect(rangeOf({ start: 2, end: 3 }, 12.5)).toEqual({ start: 2, end: 3 })
  })
})
