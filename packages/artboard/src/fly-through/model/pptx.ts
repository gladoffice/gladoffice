// SPDX-License-Identifier: Apache-2.0
// A 3D object fly-through for PowerPoint (docs/spec/fly-through.md, 5): a 3D model named
// `!!fly-through-object` on every slide at its stop's pose, and Morph as each slide's transition.
import type { ArtboardDocument } from '../../types'
import type { ModelFlyThrough } from '../../types-fly-through'
import { posterKey } from '../../model3d/camera'
import type { Track } from '../track'
import { stopPoses } from './motion'
import { flyThroughElement } from './pose'

/**
 * a copy of `doc` with the object on every slide; the deck's own fly-through is left out. The
 * object is each slide's first element (behind the others), frame-wide, with the fly-through's
 * camera and the pose as its PowerPoint transform, and the stop's poster as its picture.
 */
export function withFlyThroughModels(
  doc: ArtboardDocument,
  flyThrough: ModelFlyThrough,
  track: Track,
): ArtboardDocument {
  const poses = stopPoses(track)
  const frame = { width: track.width, height: track.height }
  const stops = new Map(track.stops.map((s, i) => [s.id, i]))
  const { flyThrough: _left, ...rest } = doc
  return {
    ...rest,
    pages: doc.pages.map((page) => {
      const i = stops.get(page.id)
      if (i === undefined) return page
      const stop = track.stops[i]!
      const el = {
        ...flyThroughElement(flyThrough, poses[i]!, frame, stop.stop.poster),
        id: `fly-through-object-${page.id}`,
      }
      if (el.poster) el.posterOf = posterKey(el)
      return {
        ...page,
        elements: [el, ...page.elements],
        transition: { effect: 'morph', duration: stop.duration },
      }
    }),
  }
}
