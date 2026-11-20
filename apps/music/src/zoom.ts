// SPDX-License-Identifier: Apache-2.0
/**
 * The score's zoom (docs/spec/music.md, Zoom and system spacing): 50–200 %, ten-point
 * steps and Fit width (up to 100 %), which a score opens with (Ctrl/⌘+0; the keys are
 * `@gladoffice/ui/zoom-keys`, loaded with the zoom group). The zoom is view state, never saved and never an undo step;
 * ScoreView applies it as CSS `zoom` on the page and lays the systems out for the page's
 * width divided by it.
 */
export const ZOOM_MIN = 0.5
export const ZOOM_MAX = 2
/** The page's widest on screen, in CSS pixels (`.music-paper`'s max-width at 100 %). */
export const PAGE_MAX = 1100

// as clampZoom and notchStep of @gladoffice/ui/wheel-zoom, which loads only on a wheel
// zoom: the editor's first open stays within its request budget (quality.md, Budgets)
const clamp = (zoom: number, max = ZOOM_MAX) => Math.min(max, Math.max(ZOOM_MIN, zoom))

/** Zoom out (-1) or in (1) by ten points, in whole percents so steps never drift. */
export const zoomStep = (zoom: number, dir: 1 | -1) =>
  clamp(Math.round(zoom * 100 + dir * 10) / 100)

/** A typed, dragged or pinched zoom: whole percents within the range. */
export const zoomTo = (zoom: number) => clamp(Math.round(zoom * 100) / 100)

/** The width the systems are laid out at: the page's width on screen divided by the zoom. */
export const layoutWidth = (areaWidth: number, zoom: number) =>
  Math.floor(Math.min(areaWidth, PAGE_MAX) / zoom)

/**
 * Fit width (up to 100 %, the toggle a score opens with; Ctrl/⌘+0): the zoom at which a full
 * page (`PAGE_MAX` wide at 100 %) fits the score area's width, never above 100 % nor below
 * 50 %, in whole percents; 100 % before anything is measured. It reads the width alone, which
 * the scrollbar never changes (`scrollbar-gutter: stable` on the score), so it cannot swing;
 * and when it is two points or less from `current` (the zoom a resize finds), `current`
 * stays.
 */
export function fitWidthZoom(areaWidth: number, current?: number): number {
  const fit = areaWidth > 0 ? clamp(Math.floor((areaWidth / PAGE_MAX) * 100) / 100, 1) : 1
  return current !== undefined && Math.abs(fit - current) <= 0.02 + 1e-9 ? current : fit
}

/** input types without text of their own */
const NON_TEXT_INPUTS = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
])
export function isTextField(el: HTMLElement): boolean {
  if (el.isContentEditable || el instanceof HTMLTextAreaElement) return true
  return el instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(el.type)
}
