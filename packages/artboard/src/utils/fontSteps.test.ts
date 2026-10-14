// SPDX-License-Identifier: Apache-2.0
// Grow and shrink font (docs/spec/editors.md, PowerPoint keys, font sizes and theme colours).
import { describe, expect, it } from 'vitest'
import { stepFontPx } from './fontSteps'

const LADDER = [
  8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 66, 72, 80, 88, 96,
]

describe('font steps', () => {
  it("grow and shrink follow PowerPoint's font sizes in a deck", () => {
    // a deck's px are 2 per point
    for (let i = 0; i + 1 < LADDER.length; i++) {
      expect(stepFontPx(LADDER[i]! * 2, 1, true)).toBe(LADDER[i + 1]! * 2)
      expect(stepFontPx(LADDER[i + 1]! * 2, -1, true)).toBe(LADDER[i]! * 2)
    }
    // between two steps: to the neighbouring step
    expect(stepFontPx(26, 1, true)).toBe(28)
    expect(stepFontPx(26, -1, true)).toBe(24)
    // past the ends: 8 pt above 96 pt, one point below 8 pt
    expect(stepFontPx(192, 1, true)).toBe(208)
    expect(stepFontPx(16, -1, true)).toBe(14)
    // the editor's size limits hold
    expect(stepFontPx(800, 1, true)).toBe(800)
    expect(stepFontPx(4, -1, true)).toBe(4)
  })

  it('a design keeps its 2 px steps', () => {
    expect(stepFontPx(26, 1, false)).toBe(28)
    expect(stepFontPx(26, -1, false)).toBe(24)
    expect(stepFontPx(4, -1, false)).toBe(4)
  })
})
