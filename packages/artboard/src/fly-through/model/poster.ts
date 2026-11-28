// SPDX-License-Identifier: Apache-2.0
// A stop's poster (docs/spec/fly-through.md, 3.2): the object at the stop's pose drawn as a
// frame-wide 3D model element's poster (model3d/poster.ts), so the drawing, its lazy
// three.js and its session cache are the 3D model element's.
import type { ModelPose, ModelFlyThrough } from '../../types-fly-through'
import { renderPoster, type DrawPoster } from '../../model3d/poster'
import type { Track } from '../track'
import { stopPoses } from './motion'
import { poseKey, flyThroughElement } from './pose'

export type { DrawPoster }

/** the poster of the object at `pose` on a frame, and the key it was drawn for */
export async function flyThroughPoster(
  flyThrough: ModelFlyThrough,
  pose: ModelPose,
  frame: { width: number; height: number },
  draw?: DrawPoster,
): Promise<{ poster: string; posterOf: string }> {
  const { poster } = await renderPoster(
    flyThroughElement(flyThrough, pose, frame),
    draw ? { draw } : {},
  )
  return { poster, posterOf: poseKey(flyThrough, pose, frame) }
}

/** the indices of the stops whose poster is missing or drawn for another pose */
export function staleStops(flyThrough: ModelFlyThrough, track: Track): number[] {
  const poses = stopPoses(track)
  return track.stops.flatMap((s, i) =>
    s.stop.poster && s.stop.posterOf === poseKey(flyThrough, poses[i]!, track) ? [] : [i],
  )
}
