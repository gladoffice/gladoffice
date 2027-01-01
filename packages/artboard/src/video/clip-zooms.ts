// SPDX-License-Identifier: Apache-2.0
// Zooms for a clip that was recorded elsewhere (docs/spec/video.md, 15, A clip recorded
// elsewhere): what was seen in its file, on the scene's clock and in the clip's box. Pure; the
// clip's menu and the zoomPath op.
import { effectsOf, nextOrder, setEffects } from '../animation/effects'
import { mediaCrop } from '../media/frame'
import type { MediaElement, Page } from '../types'
import { zoomStops, type ActionMark } from './action-zooms'
import { playable } from './media-clip'
import { clipSettings, elementWindow, sceneLength } from './model'
import { isZoomStep, zoomSteps } from './zoom-path'

/** what was seen in a video file */
export interface Watched {
  /** on the file's own clock */
  marks: ActionMark[]
  /** the picture's width by its height */
  aspect: number
}

/** a place of the picture in the clip's box; null: cropped away */
function inBox(el: MediaElement, aspect: number, [l, t, r, b]: NonNullable<ActionMark['box']>) {
  const wider = aspect / (el.width / el.height)
  const fits = el.fit === 'cover' ? Math.max : Math.min
  const crop = mediaCrop(el)
  const along = (share: number, at: number) => (edge: number) =>
    Math.min(1, Math.max(0, at + (edge - at) * share * crop.scale))
  const x = along(fits(1, wider), crop.x)
  const y = along(fits(1, 1 / wider), crop.y)
  const box = [x(l), y(t), x(r), y(b)] as const
  return box[0] < box[2] && box[1] < box[3] ? box : null
}

/** Puts zooms on the clip, in place of those it had; false when there is nothing to zoom in on. */
export function zoomClip(el: MediaElement, page: Page, { marks, aspect }: Watched): boolean {
  const scene = sceneLength(page)
  const { start, end } = elementWindow(el, scene)
  const { offset, rate } = clipSettings(el)
  const length = Math.min(end - start, scene - start, playable(el))
  const shown = marks.flatMap((mark): ActionMark[] => {
    const at = (mark.at - offset) / rate
    if (at <= 0 || at >= length) return []
    if (!mark.box) return [{ at }]
    const box = inBox(el, aspect, mark.box)
    return box ? [{ at, box }] : []
  })
  const stops = zoomStops(shown, length)
  if (!stops.length) return false
  const kept = effectsOf(el).filter((step) => !isZoomStep(step))
  setEffects(el, kept)
  const steps = zoomSteps(stops, el, length, nextOrder(page.elements))
  setEffects(el, [...kept, ...steps.map((step) => ({ ...step, at: step.at! + start }))])
  return true
}
