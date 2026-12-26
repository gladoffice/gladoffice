// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { computeSectionedSlicesF2, type BlockBox } from '@gladoffice/docs-core/pagination'

const geoms1 = [{ contentHeight: 200, forceBreak: false }]
const block = (top: number, height: number, extra?: Partial<BlockBox>): BlockBox => ({
  top,
  height,
  ...extra,
})
const lineBlock = (top: number, heights: number[], extra?: Partial<BlockBox>): BlockBox => {
  let offset = 0
  const lineBoxes = heights.map((h) => {
    const lb = { offsetInBlock: offset, height: h }
    offset += h
    return lb
  })
  return { top, height: offset, lineBoxes, ...extra }
}

describe('keep-with-next chain fit (docs-word-fidelity 4)', () => {
  it('a first footnote midway through a keepNext chain reserves the separator', () => {
    const before = block(0, 100)
    const heading = block(100, 20, { keepNext: true })
    const caption = block(120, 50, { keepNext: true, footnoteExtraPx: 30 })
    const anchor = block(170, 20)
    const slices = computeSectionedSlicesF2([before, heading, caption, anchor], geoms1, 190)
    expect(slices.map((s) => s.start)).toEqual([0, 100])
  })

  it('an overlong keepNext chain starts on a fresh page', () => {
    // Rec2013_023: Word moves the head of a chain taller than a page to the next page
    // even when the head alone fits below the text already there
    const before = block(0, 40)
    const a = lineBlock(40, [60], { keepNext: true, widowControl: false })
    const b = lineBlock(100, [60, 60, 60], { keepNext: true, widowControl: false })
    const anchor = lineBlock(280, [50], { widowControl: false })
    const slices = computeSectionedSlicesF2([before, a, b, anchor], geoms1, 330)
    expect(slices.map((s) => s.start)).toEqual([0, 40, 220])
  })

  it("a heading keeps with an anchor whose first lines' footnote turns the page", () => {
    const before = block(0, 130)
    const heading = lineBlock(130, [20], { keepNext: true })
    // two lines, the second referencing a 30 px footnote (folded into the height)
    const anchor = lineBlock(150, [20, 20], {
      height: 70,
      footnoteExtraPx: 30,
      noteBands: [{ offset: 25, height: 30 }],
    })
    const slices = computeSectionedSlicesF2([before, heading, anchor], geoms1, 220)
    expect(slices.map((s) => s.start)).toEqual([0, 130])
  })

  it("a heading keeps with a single-line anchor whose footnote's separator turns the page", () => {
    const before = block(0, 120)
    const heading = lineBlock(120, [20], { keepNext: true })
    const anchor = block(140, 50, { footnoteExtraPx: 30 })
    const slices = computeSectionedSlicesF2([before, heading, anchor], geoms1, 190)
    expect(slices.map((s) => s.start)).toEqual([0, 120])
  })

  it("a heading keeps with a keepLines anchor whose footnote's separator turns the page", () => {
    const before = block(0, 120)
    const heading = lineBlock(120, [20], { keepNext: true })
    const anchor = lineBlock(140, [10, 10], {
      keepLines: true,
      height: 50,
      footnoteExtraPx: 30,
      noteBands: [{ offset: 5, height: 30 }],
    })
    const slices = computeSectionedSlicesF2([before, heading, anchor], geoms1, 190)
    expect(slices.map((s) => s.start)).toEqual([0, 120])
  })

  it('a heading keeps with a three-line anchor that widow control moves whole', () => {
    const before = block(0, 140)
    const heading = lineBlock(140, [20], { keepNext: true })
    const anchor = lineBlock(160, [15, 15, 15])
    const slices = computeSectionedSlicesF2([before, heading, anchor], geoms1, 205)
    expect(slices.map((s) => s.start)).toEqual([0, 140])
  })

  it('a keepNext chain fits with a single-line anchor whose space after spills', () => {
    const authors = block(0, 100)
    const logos = block(100, 70, { keepNext: true })
    const caption = block(170, 38, { spaceAfterPx: 12 })
    const verso = block(208, 20, { breakBefore: true })
    const slices = computeSectionedSlicesF2([authors, logos, caption, verso], geoms1, 228)
    expect(slices.map((s) => s.start)).toEqual([0, 208])
  })
})
