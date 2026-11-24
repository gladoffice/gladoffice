// SPDX-License-Identifier: Apache-2.0
// The canvas scrollbars' arithmetic (docs/spec/editors.md, Canvas scrollbars).
import { expect, it } from 'vitest'
import { dragPan, pagePan, scrollArea, thumb } from '../src/canvas-scroll'

it('canvas scroll: no bar on an axis where the page is wholly in view', () => {
  // a 400 px page at 100..500 in an 800 px view
  expect(scrollArea(800, 100, 400, 56)).toBeNull()
  // touching both ends still fits (sub-pixel rounding included)
  expect(scrollArea(800, -0.2, 800.3, 56)).toBeNull()
  expect(scrollArea(800, 100, 900, 56)).not.toBeNull()
  expect(scrollArea(800, -10, 400, 56)).not.toBeNull()
})

it('canvas scroll: the area is the page and its margin joined with the view', () => {
  // a 2000 px page from -300: the area runs from its margin to its end's margin
  expect(scrollArea(800, -300, 2000, 56)).toEqual({ lo: -356, hi: 1756 })
  // a page panned far left, wholly out of view: the view stays in the area
  expect(scrollArea(800, -3000, 400, 56)).toEqual({ lo: -3056, hi: 800 })
  // a page partly out at the end
  expect(scrollArea(800, 600, 400, 24)).toEqual({ lo: 0, hi: 1024 })
})

it("canvas scroll: the thumb is the view's share at the view's place, never shorter than its minimum", () => {
  // area 2000 long, view 500 at its start: a quarter of a 400 px track, at 0
  expect(thumb(500, { lo: 0, hi: 2000 }, 400)).toEqual({ at: 0, size: 100 })
  // the view at the end of the area: the thumb at the track's end
  expect(thumb(500, { lo: -1500, hi: 500 }, 400)).toEqual({ at: 300, size: 100 })
  // half way
  expect(thumb(500, { lo: -750, hi: 1250 }, 400)).toEqual({ at: 150, size: 100 })
  // a huge area: the thumb keeps its 24 px and still reaches both ends
  const tiny = thumb(500, { lo: -99_500, hi: 500 }, 400)
  expect(tiny).toEqual({ at: 376, size: 24 })
})

it('canvas scroll: a thumb drag pans the area per track length and stops at its ends', () => {
  const area = { lo: 0, hi: 2000 }
  // thumb 100 of a 400 track: 300 px of track move the view 1500 px, the page the other way
  expect(dragPan(500, area, 400, 100, 30)).toBeCloseTo(-150)
  expect(dragPan(500, area, 400, 100, 300)).toBeCloseTo(-1500)
  // never past the end, nor before the start
  expect(dragPan(500, area, 400, 100, 1000)).toBeCloseTo(-1500)
  expect(dragPan(500, area, 400, 100, -50)).toBeCloseTo(0)
  // from the middle back to the start
  expect(dragPan(500, { lo: -750, hi: 1250 }, 400, 100, -400)).toBeCloseTo(750)
})

it('canvas scroll: a track click pages a view less a tenth towards the pointer', () => {
  const area = { lo: -750, hi: 1250 }
  expect(pagePan(500, area, 1)).toBeCloseTo(-450)
  expect(pagePan(500, area, -1)).toBeCloseTo(450)
  // not past the area's ends
  expect(pagePan(500, { lo: -100, hi: 1250 }, -1)).toBeCloseTo(100)
  expect(pagePan(500, { lo: -1400, hi: 600 }, 1)).toBeCloseTo(-100)
})
