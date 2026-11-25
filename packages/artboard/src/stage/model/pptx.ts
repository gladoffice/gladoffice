// SPDX-License-Identifier: Apache-2.0
// A 3D object stage for PowerPoint (docs/spec/slides-stage.md, 5): a 3D model named
// `!!stage-object` on every slide at its stop's pose, and Morph as each slide's transition.
import type { ArtboardDocument } from '../../types'
import type { ModelStage } from '../../types-stage'
import { posterKey } from '../../model3d/camera'
import type { Track } from '../track'
import { stopPoses } from './motion'
import { stageElement } from './pose'

/**
 * a copy of `doc` with the object on every slide; the deck's own stage is left out. The
 * object is each slide's first element (behind the others), frame-wide, with the stage's
 * camera and the pose as its PowerPoint transform, and the stop's poster as its picture.
 */
export function withStageModels(
  doc: ArtboardDocument,
  stage: ModelStage,
  track: Track,
): ArtboardDocument {
  const poses = stopPoses(track)
  const frame = { width: track.width, height: track.height }
  const stops = new Map(track.stops.map((s, i) => [s.id, i]))
  const { stage: _left, ...rest } = doc
  return {
    ...rest,
    pages: doc.pages.map((page) => {
      const i = stops.get(page.id)
      if (i === undefined) return page
      const stop = track.stops[i]!
      const el = {
        ...stageElement(stage, poses[i]!, frame, stop.stop.poster),
        id: `stage-object-${page.id}`,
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
