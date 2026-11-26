// SPDX-License-Identifier: Apache-2.0
// The 3D object as the editor sees it (docs/spec/slides-stage.md, 4.2 and 4.4): the model
// stage of a deck or website page, a stop's pose, and the edits the panel and the gizmo make,
// one undo step each (`editor.mapDocument` with the functions of `stage/edit.ts`).
import { editor } from '../../../store/editorStore.svelte'
import type { ArtboardDocument } from '../../../types'
import type { ModelPose, ModelStage, StageStop } from '../../../types-stage'
import { setStage, setStageStop, stageOf, stageStops, type StageTarget } from '../../../stage/edit'
import { stageTrack, type Track } from '../../../stage/track'
import { stopPoses } from '../../../stage/model/motion'

export interface StageObject {
  stage: ModelStage
  track: Track
  /** the stop's index on the track */
  index: number
  /** the pose the stop shows: its own, or the previous stop's */
  pose: ModelPose
  /** the stop has a pose of its own */
  own: boolean
}

/** the frame a deck's or website page's stage is drawn on */
export const stageFrame = (doc: ArtboardDocument) => ({ width: doc.width, height: doc.height })

/** the model stage and stop `stop`'s pose; null when there is none */
export function stageObject(
  doc: ArtboardDocument,
  target: StageTarget,
  stop: string | undefined,
): StageObject | null {
  const stage = stageOf(doc, target)
  if (stage?.kind !== 'model' || !stage.src) return null
  const track = stageTrack(stage, stageStops(doc, target), stageFrame(doc))
  const index = track.stops.findIndex((s) => s.id === stop)
  if (index < 0) return null
  return {
    stage,
    track,
    index,
    pose: stopPoses(track)[index]!,
    own: !!track.stops[index]!.stop.pose,
  }
}

/** change the stop's move or pose (null clears a field) as one undo step */
export const editStop = (
  target: StageTarget,
  stop: string,
  patch: { [K in keyof StageStop]?: StageStop[K] | null },
) => editor.mapDocument((doc) => setStageStop(doc, stop, patch, target))

/** another model for the stage: its posters go, the poses stay (one undo step) */
export function replaceModel(
  target: StageTarget,
  model: { src: string; bounds: ModelStage['bounds']; name: string },
) {
  editor.mapDocument((doc) => {
    const stage = stageOf(doc, target)
    if (stage?.kind !== 'model') return
    const stops = Object.fromEntries(
      Object.entries(stage.stops ?? {}).map(([id, { poster: _p, posterOf: _k, ...rest }]) => [
        id,
        rest,
      ]),
    )
    setStage(doc, { ...stage, ...model, stops }, target)
  })
}

/** a model file as the stage's model; throws when core cannot read it */
export async function modelFromFile(
  file: File,
): Promise<{ src: string; bounds: ModelStage['bounds']; name: string }> {
  const { readModelFile } = await import('../../../model3d/insert')
  return { ...(await readModelFile(file)), name: file.name.replace(/\.[^.]+$/, '') }
}
