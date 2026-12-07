// SPDX-License-Identifier: Apache-2.0
// Grow and shrink font (docs/spec/editors.md, PowerPoint keys, font sizes and theme colours).
import { describe, expect, it } from 'vitest'
import { FONT_SIZE_LIST, fontSizeShown, fontSizeTyped, stepFontPx } from './fontSteps'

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

  it("a deck's size field shows points and accepts half points", () => {
    // shown: points in a deck (2 px each), px in a design
    expect(fontSizeShown(36, true)).toBe(18)
    expect(fontSizeShown(21, true)).toBe(10.5)
    expect(fontSizeShown(36, false)).toBe(36)
    // typed: to the nearest half point, stored as px
    expect(fontSizeTyped(10.5, true)).toBe(21)
    expect(fontSizeTyped(10.3, true)).toBe(21)
    expect(fontSizeTyped(18, true)).toBe(36)
    expect(fontSizeTyped(37, false)).toBe(37)
    // within the editor's limits
    expect(fontSizeTyped(1, true)).toBe(4)
    expect(fontSizeTyped(4000, true)).toBe(800)
  })

  it("the size list is PowerPoint's ladder", () => {
    expect(FONT_SIZE_LIST).toEqual(LADDER)
    // every entry is a size grow and shrink stop at
    for (const pt of FONT_SIZE_LIST.slice(1))
      expect(stepFontPx(stepFontPx(pt * 2, -1, true), 1, true)).toBe(pt * 2)
  })
})
