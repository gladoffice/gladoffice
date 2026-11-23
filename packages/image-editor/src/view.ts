// SPDX-License-Identifier: Apache-2.0
// Zoom and pan (docs/spec/image-editor.md, Document): the picture's top-left corner sits
// at (x, y) in the viewport and one picture pixel is `zoom` screen pixels.

export interface View {
  zoom: number
  x: number
  y: number
}

export const MIN_ZOOM = 0.1
export const MAX_ZOOM = 32

/**
 * the picture fitted and centred in the viewport: below 100 % when it is larger; a picture
 * that would fit at twice its size or more zooms in by the largest whole factor that fits,
 * at most `upTo` (docs/spec/image-editor.md, Zoom and pan: a small picture opens zoomed in).
 * `width`: Fit width, by the width alone; a picture then taller than the viewport starts at
 * its top, the margin above it.
 */
export function fit(
  width: number,
  height: number,
  vw: number,
  vh: number,
  margin = 24,
  upTo = 1,
  byWidth = false,
): View {
  const fits = Math.min((vw - 2 * margin) / width, byWidth ? Infinity : (vh - 2 * margin) / height)
  const zoom = fits >= 1 ? Math.min(Math.max(1, upTo), Math.floor(fits)) : Math.max(MIN_ZOOM, fits)
  const y = byWidth && height * zoom > vh - 2 * margin ? margin : (vh - height * zoom) / 2
  return { zoom, x: (vw - width * zoom) / 2, y }
}

/** the most a fit zooms a small picture in: 800 % */
export const FIT_UP_TO = 8

/** zoomed to `zoom` about the viewport point (px, py), which stays where it is */
export function zoomAbout(view: View, zoom: number, px: number, py: number): View {
  const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))
  return { zoom: z, x: px - ((px - view.x) / view.zoom) * z, y: py - ((py - view.y) / view.zoom) * z }
}

/**
 * The view moved just enough, at its zoom, to show the picture box [x0, y0, x1, y1) with
 * `margin` screen px round it where there is room; a box larger than the viewport is
 * fitted and centred instead, zoomed out (docs/spec/image-editor.md, After a paste).
 */
export function reveal(view: View, box: readonly number[], vw: number, vh: number, margin = 16): View {
  const [x0, y0, x1, y1] = box as [number, number, number, number]
  const { zoom } = view
  if ((x1 - x0) * zoom > vw || (y1 - y0) * zoom > vh) {
    const z = Math.max(MIN_ZOOM, Math.min((vw - 2 * margin) / (x1 - x0), (vh - 2 * margin) / (y1 - y0)))
    return { zoom: z, x: (vw - (x0 + x1) * z) / 2, y: (vh - (y0 + y1) * z) / 2 }
  }
  /** the offset on one axis: the box's ends a, b (screen) inside 0..size, with the margin where it fits */
  const along = (a: number, b: number, size: number) => {
    const m = Math.min(margin, Math.max(0, (size - (b - a)) / 2))
    return a < m ? m - a : b > size - m ? size - m - b : 0
  }
  return {
    zoom,
    x: view.x + along(view.x + x0 * zoom, view.x + x1 * zoom, vw),
    y: view.y + along(view.y + y0 * zoom, view.y + y1 * zoom, vh),
  }
}

/** two fingers: their middle and their distance, in viewport pixels */
export interface Fingers {
  x: number
  y: number
  d: number
}

/** the view of a pinch that started at `start` with the fingers at `from` and now has them at `to` */
export function pinch(start: View, from: Fingers, to: Fingers): View {
  const v = zoomAbout(start, start.zoom * (to.d / Math.max(1, from.d)), from.x, from.y)
  return { ...v, x: v.x + to.x - from.x, y: v.y + to.y - from.y }
}

/**
 * how near (screen px) a pointer must come to a frame's handle to take it: 12, or 22 on a
 * touch screen (`pointer: coarse`), so a finger finds it (usability review, 2026-11-13); at
 * most a third of the frame's shorter side on screen (`side`), so a small frame can still
 * be dragged from inside
 */
export function handleReach(side = Infinity): number {
  return Math.min(side / 3, globalThis.matchMedia?.('(pointer: coarse)').matches ? 22 : 12)
}

/** the picture point under a viewport point */
export function toPicture(view: View, px: number, py: number): [number, number] {
  return [(px - view.x) / view.zoom, (py - view.y) / view.zoom]
}

/** the next zoom step in or out (the status bar's + and −) */
export function step(zoom: number, dir: 1 | -1): number {
  const stops = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32]
  if (dir > 0) return stops.find((s) => s > zoom + 1e-6) ?? MAX_ZOOM
  return [...stops].reverse().find((s) => s < zoom - 1e-6) ?? MIN_ZOOM
}
