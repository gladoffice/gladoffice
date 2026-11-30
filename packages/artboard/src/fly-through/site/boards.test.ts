// SPDX-License-Identifier: Apache-2.0
// A road website's sections as its boards (docs/spec/fly-through.md, 2.5).
import { describe, expect, it } from 'vitest'
import { boardTransform, restEnds } from './boards'

const frame = { width: 1440, height: 900 }

describe("a road website's boards", () => {
  it('a section taller than the viewport rests while it scrolls, then the move plays before the next top', () => {
    // a 900 px section, a 1500 px one (a phone's reflow), a 700 px one at the end of the scroll
    expect(restEnds([0, 900, 2200], [900, 1500, 700], 900, 2200)).toEqual([0, 1500, 2200])
    // never past the next top nor the end of the scroll
    expect(restEnds([0, 300], [2000, 1200], 900, 1200)).toEqual([300, 600])
  })

  it("a board is held in the viewport about its middle, in the page's own scale", () => {
    const plane = 'perspective(1000px) translateZ(-500px)'
    // section at page top 900, scroll 400 (on its way, 500 px below the viewport's top in flow):
    // it is lifted to the viewport's top and turned about the viewport's middle
    expect(
      boardTransform({ top: 900, left: 0, height: 900, scale: 1 }, 900, 900, 400, frame, plane),
    ).toBe(`translate(720px, -50px) ${plane} translate(-720px, -450px)`)
    // resting, part way through its extra height: it scrolls in flow (no lift), the middle of
    // the viewport is 300 px further down the section
    expect(
      boardTransform({ top: 900, left: 0, height: 1500, scale: 1 }, 900, 1500, 1200, frame, plane),
    ).toBe(`translate(720px, 750px) ${plane} translate(-720px, -750px)`)
    // a page scaled by a half: the same picture, in the section's own px
    expect(
      boardTransform({ top: 900, left: 20, height: 900, scale: 0.5 }, 900, 900, 400, frame, plane),
    ).toBe(`scale(2) translate(700px, -50px) ${plane} translate(-700px, -450px) scale(0.5)`)
  })
})

it("a tall portrait space board rests in the viewport in the page's own scale", () => {
  const portrait = { width: 390, height: 750 }
  const [end] = restEnds([0, 1500], [1500, 750], portrait.height, 1500)
  expect(end).toBe(750)
  const section = { top: 0, left: 0, height: 1500, scale: 0.5 }
  const plane = 'perspective(650px) matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1)'
  expect(boardTransform(section, 0, end!, 275, portrait, plane)).toBe(
    `scale(2) translate(195px, 650px) ${plane} translate(-195px, -650px) scale(0.5)`,
  )
  expect(boardTransform(section, 0, end!, 975, portrait, plane)).toBe(
    `scale(2) translate(195px, 1350px) ${plane} translate(-195px, -1125px) scale(0.5)`,
  )
})
