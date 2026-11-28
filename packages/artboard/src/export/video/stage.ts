// SPDX-License-Identifier: Apache-2.0
// The continuous stage in a video export (docs/spec/slides-stage.md, 5): each slide's time
// shows its stop at rest; the move between two slides is drawn frame by frame, the stage's
// picture at `t = moveT(...)` under the slides laid out by the kind's `planes(track, t)`,
// each slide's own fill under the stage. The plan and the scene are pure (stage-frames.ts);
// here the kinds load for their planes (in the worker or on the page); the stage's pictures
// are drawn on the page (./stage-picture.ts).
import { loadStageKind } from '../../stage/load'
import type { PlaneShot } from '../../stage/kind'
import type { VideoStage } from './stage-frames'

export * from './stage-frames'

/** the kind's planes, loaded once (in the worker or on the page) */
export async function stagePlanes(vs: VideoStage): Promise<(t: number) => PlaneShot[]> {
  const kind = await loadStageKind(vs.stage.kind)
  // a road reads its half width from the stage its track was last given
  if (vs.stage.kind === 'road')
    (await import('../../stage/road/camera')).rememberStage(vs.track, vs.stage)
  // a space reads which boards show from its stage
  if (vs.stage.kind === 'space')
    (await import('../../stage/space/planes')).rememberSpace(vs.track, vs.stage)
  // a canvas's planes read its boards the same way
  if (vs.stage.kind === 'canvas')
    (await import('../../stage/canvas/camera')).rememberCanvas(vs.track, vs.stage)
  return (t) => kind.planes(vs.track, t)
}
