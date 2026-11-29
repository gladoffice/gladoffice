// SPDX-License-Identifier: Apache-2.0
// The fly-through in a video export (docs/spec/fly-through.md, 5): each slide's time
// shows its stop at rest; the move between two slides is drawn frame by frame, the fly-through's
// picture at `t = moveT(...)` under the slides laid out by the kind's `planes(track, t)`,
// each slide's own fill under the fly-through. The plan and the scene are pure (fly-through-frames.ts);
// here the kinds load for their planes (in the worker or on the page); the fly-through's pictures
// are drawn on the page (./fly-through-picture.ts).
import { loadFlyThroughKind } from '../../fly-through/load'
import { canvasOf, slidesOf } from '../../fly-through/slides'
import { flyThroughTrack } from '../../fly-through/track'
import type { PlaneShot } from '../../fly-through/kind'
import type { VideoFlyThrough } from './fly-through-frames'

export * from './fly-through-frames'

/** the kind's planes, loaded once (in the worker or on the page) */
export async function flyThroughPlanes(vs: VideoFlyThrough): Promise<(t: number) => PlaneShot[]> {
  const mode = slidesOf(vs.flyThrough)
  if (mode === 'flat') return () => []
  const flyThrough = mode === 'canvas' ? canvasOf(vs.flyThrough)! : vs.flyThrough
  const track = mode === 'canvas' ? flyThroughTrack(flyThrough, vs.track.stops, vs.track) : vs.track
  const kind = await loadFlyThroughKind(flyThrough.kind)
  // a road reads its half width from the fly-through its track was last given
  if (flyThrough.kind === 'road')
    (await import('../../fly-through/road/camera')).rememberFlyThrough(track, flyThrough)
  // a space reads which boards show from its fly-through
  if (flyThrough.kind === 'space')
    (await import('../../fly-through/space/planes')).rememberSpace(track, flyThrough)
  // a canvas's planes read its boards the same way
  if (flyThrough.kind === 'canvas')
    (await import('../../fly-through/canvas/camera')).rememberCanvas(track, flyThrough)
  return (t) => kind.planes(track, t)
}
