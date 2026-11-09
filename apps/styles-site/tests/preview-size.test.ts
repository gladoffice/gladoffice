// SPDX-License-Identifier: Apache-2.0
// The full-screen preview's sizing (docs/spec/styles-site.md, The preview bar, Full screen,
// Resizable): the rules are part of the page's inline script, so they are tried as the page
// runs them.
import { expect, it } from 'vitest'
import { PREVIEW_SIZE, STYLE_TOP } from '../src/lib/scripts'

interface Size {
  pvMax: (room: number) => number
  pvClamp: (value: number, max: number) => number
  pvDrag: (start: number, travel: number) => number
  pvKey: (key: string, shift: boolean, value: number, max: number) => number | null
  pvFits: (width: number, height: number) => boolean
}
const size = new Function(
  `${PREVIEW_SIZE}return{pvMax:pvMax,pvClamp:pvClamp,pvDrag:pvDrag,pvKey:pvKey,pvFits:pvFits}`,
)() as Size

it('the full-screen preview starts at the room under the bar and keeps 320 px at least', () => {
  // 16 px kept on each side
  expect(size.pvMax(1920)).toBe(1888)
  expect(size.pvMax(300)).toBe(320)
  // the full size (Infinity) is the room; the least is 320 px
  expect(size.pvClamp(Infinity, 1888)).toBe(1888)
  expect(size.pvClamp(100, 1888)).toBe(320)
  expect(size.pvClamp(800.4, 1888)).toBe(800)
  expect(STYLE_TOP).toContain(PREVIEW_SIZE)
})

it("a dragged border changes the size by twice the pointer's travel", () => {
  expect(size.pvDrag(1000, 50)).toBe(1100)
  expect(size.pvDrag(1000, -120)).toBe(760)
})

it('the border sliders step 10 px, 100 px with Shift, and Home and End go to the limits', () => {
  expect(size.pvKey('ArrowLeft', false, 800, 1888)).toBe(790)
  expect(size.pvKey('ArrowDown', false, 800, 1888)).toBe(790)
  expect(size.pvKey('ArrowRight', false, 800, 1888)).toBe(810)
  expect(size.pvKey('ArrowUp', true, 800, 1888)).toBe(900)
  expect(size.pvKey('ArrowLeft', true, 800, 1888)).toBe(700)
  expect(size.pvKey('Home', false, 800, 1888)).toBe(320)
  expect(size.pvKey('End', false, 800, 1888)).toBe(1888)
  expect(size.pvKey('a', false, 800, 1888)).toBeNull()
})

it('the borders are offered only where the room is 640 px wide and 352 px high', () => {
  expect(size.pvFits(640, 352)).toBe(true)
  expect(size.pvFits(639, 900)).toBe(false)
  expect(size.pvFits(1280, 351)).toBe(false)
  expect(size.pvFits(390, 800)).toBe(false)
})
