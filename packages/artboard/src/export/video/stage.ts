// SPDX-License-Identifier: Apache-2.0
// The continuous stage in a video export (docs/spec/slides-stage.md, 5): each slide's time
// shows its stop at rest; the move between two slides is drawn frame by frame, the stage's
// picture at `t = moveT(...)` under the slides laid out by the kind's `planes(track, t)`,
// each slide's own fill under the stage. The plan and the scene are pure (stage-frames.ts);
// here the kinds load and the stage's pictures are drawn on the page (the kinds' stills).
import { loadStageKind } from '../../stage/load'
import type { PlaneShot } from '../../stage/kind'
import type { Picture } from './draw'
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

/**
 * The stage at `t` as a picture of the page's frame (page px) at `scale` output px per page
 * px: the kind's still, drawn on the page (a still may need the DOM or WebGL)
 */
export async function stagePicture(vs: VideoStage, t: number, scale: number): Promise<Picture> {
  const { width, height } = vs.track
  const kind = await loadStageKind(vs.stage.kind)
  const url = await kind.still(vs.stage, vs.track, t, { width, height })
  const image = new Image()
  image.src = url
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  return { image: await createImageBitmap(canvas), rect: { x: 0, y: 0, w: width, h: height } }
}
