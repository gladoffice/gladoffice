// SPDX-License-Identifier: Apache-2.0
// A stop's poster (docs/spec/slides-stage.md, 3.2): the object at the stop's pose drawn as a
// frame-wide 3D model element's poster (model3d/poster.ts), so the drawing, its lazy
// three.js and its session cache are the 3D model element's.
import type { ModelPose, ModelStage } from '../../types-stage'
import { renderPoster, type DrawPoster } from '../../model3d/poster'
import type { Track } from '../track'
import { stopPoses } from './motion'
import { poseKey, stageElement } from './pose'

export type { DrawPoster }

/** the poster of the object at `pose` on a frame, and the key it was drawn for */
export async function stagePoster(
  stage: ModelStage,
  pose: ModelPose,
  frame: { width: number; height: number },
  draw?: DrawPoster,
): Promise<{ poster: string; posterOf: string }> {
  const { poster } = await renderPoster(stageElement(stage, pose, frame), draw ? { draw } : {})
  return { poster, posterOf: poseKey(stage, pose, frame) }
}

/** the indices of the stops whose poster is missing or drawn for another pose */
export function staleStops(stage: ModelStage, track: Track): number[] {
  const poses = stopPoses(track)
  return track.stops.flatMap((s, i) =>
    s.stop.poster && s.stop.posterOf === poseKey(stage, poses[i]!, track) ? [] : [i],
  )
}
