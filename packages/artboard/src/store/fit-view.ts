// SPDX-License-Identifier: Apache-2.0
// The canvas's fits as plain geometry (docs/spec/editors/design-editing.md, Status bar zoom
// group): the zoom and pan that show a page in the canvas. `editor.fit` applies them.
import { clamp } from '../utils/geometry'

export const FIT_MARGIN = 56
/** a video's frame: the preview stage's margin, so the frame keeps its size on Play (video.md, 3) */
export const VIDEO_FIT_MARGIN = 24
/** the margin a whole-page fit keeps along the axis that limits it (a third of the other) */
export const FIT_TIGHT_MARGIN = Math.round(FIT_MARGIN / 3)

/** how a fit fills the canvas (`editor.fit`; 'viewport' fits a site's screen as 'page') */
export type FitMode = 'page' | 'width' | 'viewport'

/**
 * The zoom that puts a whole `width` × `height` page in a `vw` × `vh` canvas: the axis that
 * limits it (the page's height in a wide canvas, its width in a tall one) keeps the tight
 * margin and the other the full one; of the two ways round, the larger page.
 */
function fitAllZoom(vw: number, vh: number, width: number, height: number): number {
  const z = (across: number, down: number) =>
    Math.min((vw - across * 2) / width, (vh - down * 2) / height)
  return Math.max(z(FIT_MARGIN, FIT_TIGHT_MARGIN), z(FIT_TIGHT_MARGIN, FIT_MARGIN))
}

/**
 * A `shown` page fitted in a `canvas`: 'width' fills the width, from the top; 'page' and
 * 'viewport' show all of it, a video's frame with the preview stage's margin, as large as the
 * stage draws it (docs/spec/video.md, 3). Zoom 5 % to 200 %.
 */
export function fitView(
  mode: FitMode,
  canvas: { width: number; height: number },
  shown: { width: number; height: number },
  video: boolean,
): { zoom: number; pan: { x: number; y: number } } {
  const { width: vw, height: vh } = canvas
  const { width, height } = shown
  const m = video ? VIDEO_FIT_MARGIN : FIT_MARGIN
  const long = mode === 'width'
  const zoom = clamp(
    long
      ? (vw - m * 2) / width
      : video
        ? Math.min((vw - m * 2) / width, (vh - m * 2) / height)
        : fitAllZoom(vw, vh, width, height),
    0.05,
    2,
  )
  return { zoom, pan: { x: (vw - width * zoom) / 2, y: long ? m : (vh - height * zoom) / 2 } }
}
