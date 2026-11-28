// SPDX-License-Identifier: Apache-2.0
// A fly-through's still at a driver value (docs/spec/fly-through.md, 2.2): made by its kind once,
// cached for the session by the fly-through's content hash, the stops, t and the size.
import { fnv1a } from '../animation/random'
import type { FlyThrough } from '../types-fly-through'
import { loadFlyThroughKindWithArt as loadFlyThroughKind } from './load-art'
import type { FlyThroughShot } from './shot'
import { flyThroughTrack, type Track } from './track'

const hashes = new WeakMap<FlyThrough, number>()
const stills = new Map<string, Promise<string>>()
/** stills kept at most (a deck of thumbnails, its exports at a few sizes) */
const KEEP = 400

/** the fly-through's content hash, once per fly-through object (the model's data stays in memory) */
function flyThroughHash(flyThrough: FlyThrough): number {
  let h = hashes.get(flyThrough)
  if (h === undefined) hashes.set(flyThrough, (h = fnv1a(JSON.stringify(flyThrough))))
  return h
}

/** the shot's track over its frame */
export function shotTrack(shot: FlyThroughShot, size: { width: number; height: number }): Track {
  return flyThroughTrack(shot.flyThrough, shot.stops, shot.frame ?? size)
}

/** the picture of the shot's fly-through at its t, `size` the frame's CSS px */
export function flyThroughStill(
  shot: FlyThroughShot,
  size: { width: number; height: number },
): Promise<string> {
  const frame = shot.frame ?? size
  const key = [
    flyThroughHash(shot.flyThrough),
    shot.stops.map((s) => s.id).join(','),
    shot.t,
    frame.width,
    frame.height,
  ].join('|')
  let still = stills.get(key)
  if (!still) {
    still = loadFlyThroughKind(shot.flyThrough.kind).then((kind) =>
      kind.still(shot.flyThrough, shotTrack(shot, frame), shot.t, frame),
    )
    // a failed still is made again next time
    still.catch(() => stills.delete(key))
    if (stills.size >= KEEP) stills.delete(stills.keys().next().value!)
    stills.set(key, still)
  }
  return still
}

/** the shot with its still made (the exports: drawn at once when the page mounts) */
export async function withStill(
  shot: FlyThroughShot,
  size: { width: number; height: number },
): Promise<FlyThroughShot> {
  return shot.still ? shot : { ...shot, still: await flyThroughStill(shot, size) }
}
