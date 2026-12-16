// SPDX-License-Identifier: Apache-2.0
// The 3D model as the editor sees it (docs/spec/fly-through.md, 4.2 and 4.4): the model
// fly-through of a deck or website page, a stop's pose, and the edits the panel and the gizmo make,
// one undo step each (`editor.mapDocument` with the functions of `fly-through/edit.ts`).
import { editor } from '../../../store/editorStore.svelte'
import type { ArtboardDocument } from '../../../types'
import type { ModelPose, ModelFlyThrough, FlyThroughStop } from '../../../types-fly-through'
import {
  setFlyThrough,
  setFlyThroughStop,
  flyThroughOf,
  flyThroughStops,
  type FlyThroughTarget,
} from '../../../fly-through/edit'
import { flyThroughTrack, type Track } from '../../../fly-through/track'
import { stopPoses } from '../../../fly-through/model/motion'

interface FlyThroughObject {
  flyThrough: ModelFlyThrough
  track: Track
  /** the stop's index on the track */
  index: number
  /** the pose the stop shows: its own, or the previous stop's */
  pose: ModelPose
  /** the stop has a pose of its own */
  own: boolean
}

/** the frame a deck's or website page's fly-through is drawn on */
export const flyThroughFrame = (doc: ArtboardDocument) => ({ width: doc.width, height: doc.height })

/** the model fly-through and stop `stop`'s pose; null when there is none */
export function flyThroughObject(
  doc: ArtboardDocument,
  target: FlyThroughTarget,
  stop: string | undefined,
): FlyThroughObject | null {
  const flyThrough = flyThroughOf(doc, target)
  if (flyThrough?.kind !== 'model' || !flyThrough.src) return null
  const track = flyThroughTrack(flyThrough, flyThroughStops(doc, target), flyThroughFrame(doc))
  const index = track.stops.findIndex((s) => s.id === stop)
  if (index < 0) return null
  return {
    flyThrough,
    track,
    index,
    pose: stopPoses(track)[index]!,
    own: !!track.stops[index]!.stop.pose,
  }
}

/** change the stop's move or pose (null clears a field) as one undo step */
export const editStop = (
  target: FlyThroughTarget,
  stop: string,
  patch: { [K in keyof FlyThroughStop]?: FlyThroughStop[K] | null },
) => editor.mapDocument((doc) => setFlyThroughStop(doc, stop, patch, target))

/**
 * the model for the fly-through: the 3D model fly-through only exists once its model is
 * picked (4.1), so on a document without one it sets it; on a 3D model fly-through its posters
 * go, the poses stay. One undo step either way.
 */
export function replaceModel(
  target: FlyThroughTarget,
  model: { src: string; bounds: ModelFlyThrough['bounds']; name: string },
) {
  editor.mapDocument((doc) => {
    const flyThrough = flyThroughOf(doc, target) ?? { kind: 'model', ...model }
    if (flyThrough.kind !== 'model') return
    const stops = Object.fromEntries(
      Object.entries(flyThrough.stops ?? {}).map(([id, { poster: _p, posterOf: _k, ...rest }]) => [
        id,
        rest,
      ]),
    )
    setFlyThrough(doc, { ...flyThrough, ...model, stops }, target)
  })
}

/** a model file as the fly-through's model; throws when core cannot read it */
export async function modelFromFile(
  file: File,
): Promise<{ src: string; bounds: ModelFlyThrough['bounds']; name: string }> {
  const { readModelFile } = await import('../../../model3d/insert')
  return { ...(await readModelFile(file)), name: file.name.replace(/\.[^.]+$/, '') }
}
