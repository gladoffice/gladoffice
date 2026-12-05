// SPDX-License-Identifier: Apache-2.0
// The empty deck's Choose a template button (docs/spec/editors/presentation.md, Choose a template).
import { describe, expect, it } from 'vitest'
import { createDocument } from '../../utils/factory'
import { layoutElements, layoutsOf } from '../../layouts/layouts'
import { choosePlace, contentBottom } from './choose-template-place'

const HEIGHT = 32
const MARGIN = 12

/** a 1920 × 1080 Title Slide shown at `zoom`, its top at `top` in a view `view` px tall */
function place(zoom: number, top: number, view: number) {
  const doc = createDocument({ width: 1920, height: 1080 })
  const title = layoutsOf(doc).find((l) => l.id === 'title-slide')!
  const elements = layoutElements(title)
  const lowest = top + contentBottom(elements) * zoom
  return {
    lowest,
    slideBottom: top + 1080 * zoom,
    at: choosePlace({
      slideTop: top,
      slideBottom: top + 1080 * zoom,
      content: lowest,
      viewTop: 0,
      viewBottom: view,
      height: HEIGHT,
      margin: MARGIN,
    }),
  }
}

describe("the empty deck's Choose a template button", () => {
  it("the empty deck's Choose a template button sits over the slide without covering a placeholder and changes no zoom", () => {
    // a desktop (a 1080 px slide at 0.55 in a 700 px view), a small laptop (0.4 in 520 px)
    for (const [zoom, top, view] of [
      [0.55, 40, 700],
      [0.4, 30, 520],
    ] as const) {
      const { at, lowest, slideBottom } = place(zoom, top, view)
      expect(at?.on).toBe('slide')
      // clear of the subtitle placeholder, inside the slide
      expect(at!.top).toBeGreaterThanOrEqual(lowest + MARGIN)
      expect(at!.top + HEIGHT).toBeLessThanOrEqual(slideBottom - MARGIN + 0.01)
    }
  })

  it('goes below the slide when the slide has no room, and nowhere when neither has', () => {
    // a phone: the slide fills the width at 0.18, the band under the subtitle is too thin
    const phone = place(0.18, 20, 600)
    expect(phone.at).toEqual({ top: phone.slideBottom + MARGIN, on: 'below' })
    // zoomed in: the slide runs past the view's bottom; no grey area either
    expect(place(1.5, -200, 700).at).toBeNull()
    // zoomed out far: room on the slide again? the band is 3 % of a tiny slide: below it
    expect(place(0.1, 20, 700).at?.on).toBe('below')
  })

  it('measures a turned element by its corners and skips hidden ones', () => {
    const base = { x: 0, y: 0, width: 200, height: 20, rotation: 90, opacity: 1 }
    expect(contentBottom([{ ...base, id: 'a', type: 'shape' } as never])).toBeCloseTo(110)
    expect(contentBottom([{ ...base, id: 'b', type: 'shape', hidden: true } as never])).toBe(0)
  })

  it("counts a background picture as content down to the slide's bottom edge", () => {
    const page = { backgroundImage: { src: 'data:image/png;base64,AA', mode: 'fill' as const } }
    expect(contentBottom([], { page, height: 1080 })).toBe(1080)
    // so the button goes below the slide, never over the picture
    const at = choosePlace({
      slideTop: 0,
      slideBottom: 540,
      content: 540,
      viewTop: 0,
      viewBottom: 700,
      height: HEIGHT,
      margin: MARGIN,
    })
    expect(at?.on).toBe('below')
    expect(contentBottom([], { page: {}, height: 1080 })).toBe(0)
  })
})
