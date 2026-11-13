// SPDX-License-Identifier: Apache-2.0
/**
 * Where a context menu shows (docs/spec/scene3d.md, The editor › Menus): at the pointer,
 * inside the window. The editor page has `contain: strict`, so a `position: fixed` menu is
 * placed from the page's corner, not the window's: the corner is measured and taken off.
 */

type Point = { x: number; y: number }
type Size = { width: number; height: number }

const MARGIN = 4

/**
 * The menu's left and top in its containing block: at the pointer, moved left to stay in
 * the window, and above the pointer when there is no room below.
 */
export function menuPlace(
  at: Point,
  size: Size,
  origin: Point,
  view: Size,
): { left: number; top: number } {
  const x = Math.max(MARGIN, Math.min(at.x, view.width - MARGIN - size.width))
  const below = at.y + size.height <= view.height - MARGIN
  const y = Math.max(
    MARGIN,
    below ? at.y : Math.min(at.y - size.height, view.height - MARGIN - size.height),
  )
  return { left: x - origin.x, top: y - origin.y }
}

/** places a shown `position: fixed` menu at a point in the window */
export function placeMenu(panel: HTMLElement, at: Point): void {
  panel.style.left = '0px'
  panel.style.top = '0px'
  const box = panel.getBoundingClientRect()
  const { left, top } = menuPlace(
    at,
    { width: box.width, height: box.height },
    { x: box.left, y: box.top },
    { width: window.innerWidth, height: window.innerHeight },
  )
  panel.style.left = `${left}px`
  panel.style.top = `${top}px`
}
