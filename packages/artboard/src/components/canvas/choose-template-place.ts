// SPDX-License-Identifier: Apache-2.0
// Where an empty deck's "Or Choose a template" goes (docs/spec/editors/presentation.md,
// Choose a template): in the free band between the slide's lowest element and its bottom
// edge, else in the grey area below the slide, else nowhere. Screen px, so every zoom,
// scroll and screen size is measured as it is shown.
import type { CanvasElement, Page } from '../../types'

/**
 * the lowest bottom of the elements on the slide (page px); its top when it has none; the
 * slide's bottom edge when `slide`'s page has a background picture, which fills it
 */
export function contentBottom(
  elements: readonly CanvasElement[],
  slide?: { page: Pick<Page, 'backgroundImage'>; height: number },
): number {
  if (slide?.page.backgroundImage) return slide.height
  let bottom = 0
  for (const el of elements) {
    if (el.hidden) continue
    // a turned element reaches as far down as its corners do
    const turn = ((el.rotation ?? 0) * Math.PI) / 180
    const half = (Math.abs(Math.sin(turn)) * el.width + Math.abs(Math.cos(turn)) * el.height) / 2
    bottom = Math.max(bottom, el.y + el.height / 2 + half)
  }
  return bottom
}

interface PlaceInput {
  /** the slide's top and bottom edges on screen */
  slideTop: number
  slideBottom: number
  /** the lowest element's bottom on screen */
  content: number
  /** the visible area's top and bottom */
  viewTop: number
  viewBottom: number
  /** the button's height, and the room it keeps from anything */
  height: number
  margin: number
}

/**
 * The button's top on screen and where it is, or null when it fits nowhere without
 * covering something (the rail's Templates button is still there).
 */
export function choosePlace(p: PlaceInput): { top: number; on: 'slide' | 'below' } | null {
  const need = p.height + 2 * p.margin
  const top = p.slideBottom - p.margin - p.height
  if (p.slideBottom - Math.max(p.content, p.slideTop) >= need && top >= p.viewTop)
    if (top + p.height <= p.viewBottom) return { top, on: 'slide' }
  const below = Math.max(p.slideBottom, p.viewTop) + p.margin
  if (p.viewBottom - Math.max(p.slideBottom, p.viewTop) >= need) return { top: below, on: 'below' }
  return null
}
