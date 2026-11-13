// SPDX-License-Identifier: Apache-2.0
/**
 * The score's zoom (docs/spec/music.md, Zoom and system spacing): 50–200 %, ten-point
 * steps, the one fit (width & height) and its keys. The zoom is view state, never saved
 * and never an undo step; ScoreView applies it as CSS `zoom` on the page and lays the
 * systems out for the page's width divided by it.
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
 * Fit width & height: the zoom at which the tallest system fits the visible height,
 * never above 100 % nor below 50 %; 100 % before anything is measured.
 */
export function fitZoom(tallest: number, view: number): number {
  if (!(tallest > 0) || !(view > 0)) return 1
  return clamp(Math.floor((view / tallest) * 100) / 100, 1)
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

export type ZoomKey = 'in' | 'out' | 'fit' | 'actual'

/**
 * Ctrl/⌘+= (or +) zooms in, Ctrl/⌘+− out, Ctrl/⌘+0 fits and Ctrl/⌘+Alt+1 is 100 %, by
 * key or key code so they work on any layout; a text field keeps them.
 */
export function zoomKey(event: KeyboardEvent): ZoomKey | undefined {
  if (!(event.ctrlKey || event.metaKey)) return undefined
  if (event.target instanceof HTMLElement && isTextField(event.target)) return undefined
  const { key, code } = event
  if (event.altKey)
    return code === 'Digit1' || code === 'Numpad1' || key === '1' ? 'actual' : undefined
  if (key === '=' || key === '+' || code === 'Equal' || code === 'NumpadAdd') return 'in'
  if (key === '-' || key === '_' || code === 'Minus' || code === 'NumpadSubtract') return 'out'
  if (key === '0' || code === 'Digit0' || code === 'Numpad0') return 'fit'
  return undefined
}
