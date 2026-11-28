// SPDX-License-Identifier: Apache-2.0
// A stage's still at a driver value (docs/spec/slides-stage.md, 2.2): made by its kind once,
// cached for the session by the stage's content hash, the stops, t and the size.
import { fnv1a } from '../animation/random'
import type { Stage } from '../types-stage'
import { loadStageKindWithArt as loadStageKind } from './load-art'
import type { StageShot } from './shot'
import { stageTrack, type Track } from './track'

const hashes = new WeakMap<Stage, number>()
const stills = new Map<string, Promise<string>>()
/** stills kept at most (a deck of thumbnails, its exports at a few sizes) */
const KEEP = 400

/** the stage's content hash, once per stage object (the model's data stays in memory) */
function stageHash(stage: Stage): number {
  let h = hashes.get(stage)
  if (h === undefined) hashes.set(stage, (h = fnv1a(JSON.stringify(stage))))
  return h
}

/** the shot's track over its frame */
export function shotTrack(shot: StageShot, size: { width: number; height: number }): Track {
  return stageTrack(shot.stage, shot.stops, shot.frame ?? size)
}

/** the picture of the shot's stage at its t, `size` the frame's CSS px */
export function stageStill(
  shot: StageShot,
  size: { width: number; height: number },
): Promise<string> {
  const frame = shot.frame ?? size
  const key = [
    stageHash(shot.stage),
    shot.stops.map((s) => s.id).join(','),
    shot.t,
    frame.width,
    frame.height,
  ].join('|')
  let still = stills.get(key)
  if (!still) {
    still = loadStageKind(shot.stage.kind).then((kind) =>
      kind.still(shot.stage, shotTrack(shot, frame), shot.t, frame),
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
  shot: StageShot,
  size: { width: number; height: number },
): Promise<StageShot> {
  return shot.still ? shot : { ...shot, still: await stageStill(shot, size) }
}
