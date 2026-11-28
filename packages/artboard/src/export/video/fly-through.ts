// SPDX-License-Identifier: Apache-2.0
// The fly-through in a video export (docs/spec/fly-through.md, 5): each slide's time
// shows its stop at rest; the move between two slides is drawn frame by frame, the fly-through's
// picture at `t = moveT(...)` under the slides laid out by the kind's `planes(track, t)`,
// each slide's own fill under the fly-through. The plan and the scene are pure (fly-through-frames.ts);
// here the kinds load for their planes (in the worker or on the page); the fly-through's pictures
// are drawn on the page (./fly-through-picture.ts).
import { loadFlyThroughKind } from '../../fly-through/load'
import type { PlaneShot } from '../../fly-through/kind'
import type { VideoFlyThrough } from './fly-through-frames'

export * from './fly-through-frames'

/** the kind's planes, loaded once (in the worker or on the page) */
export async function flyThroughPlanes(vs: VideoFlyThrough): Promise<(t: number) => PlaneShot[]> {
  const kind = await loadFlyThroughKind(vs.flyThrough.kind)
  // a road reads its half width from the fly-through its track was last given
  if (vs.flyThrough.kind === 'road')
    (await import('../../fly-through/road/camera')).rememberFlyThrough(vs.track, vs.flyThrough)
  // a space reads which boards show from its fly-through
  if (vs.flyThrough.kind === 'space')
    (await import('../../fly-through/space/planes')).rememberSpace(vs.track, vs.flyThrough)
  // a canvas's planes read its boards the same way
  if (vs.flyThrough.kind === 'canvas')
    (await import('../../fly-through/canvas/camera')).rememberCanvas(vs.track, vs.flyThrough)
  return (t) => kind.planes(vs.track, t)
}
