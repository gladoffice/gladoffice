// SPDX-License-Identifier: Apache-2.0
// Grow and shrink font (docs/spec/editors.md, PowerPoint keys, font sizes and theme colours).
import { describe, expect, it } from 'vitest'
import {
  FONT_SIZE_LIST,
  fontSizeTyped,
  parseBoxLength,
  parseTextLength,
  stepFontPx,
  textLengthPx,
  textLengthShown,
  textUnit,
} from './fontSteps'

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
    expect(textLengthShown(36, true)).toBe(18)
    expect(textLengthShown(21, true)).toBe(10.5)
    expect(textLengthShown(36, false)).toBe(36)
    // typed: to the nearest half point, stored as px
    expect(fontSizeTyped(10.5, true)).toBe(21)
    expect(fontSizeTyped(10.3, true)).toBe(21)
    expect(fontSizeTyped(18, true)).toBe(36)
    expect(fontSizeTyped(37, false)).toBe(37)
    // within the editor's limits
    expect(fontSizeTyped(1, true)).toBe(4)
    expect(fontSizeTyped(4000, true)).toBe(800)
  })

  // docs/spec/editors/design-slides-more.md, Units in the fields
  it('a typed text length: a px in a deck is a deck px (2 a point), other units convert', () => {
    expect(textUnit(true)).toBe('pt')
    expect(textUnit(false)).toBe('px')
    // a deck's field is in points: a bare number is points, 24px is 24 deck px = 12 pt
    expect(parseTextLength('18', true)).toBe(18)
    expect(parseTextLength('24px', true)).toBe(12)
    expect(parseTextLength('24 像素', true)).toBe(12)
    expect(parseTextLength('２４ｐｘ', true)).toBe(12)
    expect(parseTextLength('12pt', true)).toBe(12)
    expect(parseTextLength('1in', true)).toBe(72)
    // a design's field is in px: 12pt converts by CSS (96 px, 72 pt to the inch)
    expect(parseTextLength('16', false)).toBe(16)
    expect(parseTextLength('12pt', false)).toBe(16)
    expect(parseTextLength('24px', false)).toBe(24)
    // no value, or a unit that is no length
    expect(parseTextLength('abc', true)).toBeNull()
    expect(parseTextLength('2em', false)).toBeNull()
    // shown and stored: points of 2 px in a deck, px in a design
    expect(textLengthShown(24, true)).toBe(12)
    expect(textLengthShown(24, false)).toBe(24)
    expect(textLengthPx(12, true)).toBe(24)
    expect(textLengthPx(12, false)).toBe(12)
  })

  it("a typed X, Y, W or H: px as page px, other lengths at the page's inch", () => {
    expect(parseBoxLength('120', false)).toBe(120)
    expect(parseBoxLength('120px', false)).toBe(120)
    expect(parseBoxLength('1in', false)).toBe(96)
    expect(parseBoxLength('120px', true)).toBe(120)
    expect(parseBoxLength('1in', true)).toBe(144)
    expect(parseBoxLength('2em', true)).toBeNull()
  })

  it("the size list is PowerPoint's ladder", () => {
    expect(FONT_SIZE_LIST).toEqual(LADDER)
    // every entry is a size grow and shrink stop at
    for (const pt of FONT_SIZE_LIST.slice(1))
      expect(stepFontPx(stepFontPx(pt * 2, -1, true), 1, true)).toBe(pt * 2)
  })
})
