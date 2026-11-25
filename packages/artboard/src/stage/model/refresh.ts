// SPDX-License-Identifier: Apache-2.0
// Drawing stale stop posters again (docs/spec/slides-stage.md, 3.2), as a 3D model element's
// (model3d/refresh.ts): each new poster goes into the document without an undo step, and
// only while that stop still has the model and the pose it was drawn for.
import type { ArtboardDocument } from '../../types'
import type { ModelStage } from '../../types-stage'
import { canvasHost } from '../../components/canvas/host'
import { setStageStop, stageOf, stageStops, type StageTarget } from '../edit'
import { stageTrack, type Track } from '../track'
import { stopPoses } from './motion'
import { poseKey } from './pose'
import { stagePoster, staleStops, type DrawPoster } from './poster'

/** where the stage holding stop `id` lives: the deck, or the website page with that section */
function targetOf(doc: ArtboardDocument, id: string): StageTarget | undefined {
  if (stageOf(doc) && doc.pages.some((p) => p.id === id)) return {}
  const page = doc.pages.find((p) => p.stage && p.elements.some((el) => el.id === id))
  return page ? { page: page.id } : undefined
}

const pending = new Set<string>()

/** Draw every stale stop poster of a model stage again, one at a time. */
export async function refreshStagePosters(
  stage: ModelStage,
  track: Track,
  draw?: DrawPoster,
): Promise<void> {
  const frame = { width: track.width, height: track.height }
  const poses = stopPoses(track)
  for (const i of staleStops(stage, track)) {
    const id = track.stops[i]!.id
    const key = poseKey(stage, poses[i]!, frame)
    const job = `${id}|${key}`
    if (pending.has(job)) continue
    pending.add(job)
    try {
      const drawn = await stagePoster(stage, poses[i]!, frame, draw)
      canvasHost.mapDocument(
        (doc) => {
          const target = targetOf(doc, id)
          const now = target && stageOf(doc, target)
          if (now?.kind !== 'model') return
          const nowTrack = stageTrack(now, stageStops(doc, target), frame)
          const at = nowTrack.stops.findIndex((s) => s.id === id)
          if (at < 0 || poseKey(now, stopPoses(nowTrack)[at]!, frame) !== drawn.posterOf) return
          setStageStop(doc, id, drawn, target)
        },
        { noHistory: true },
      )
    } catch {
      // no WebGL, or a model core cannot read: the stop keeps the poster it has
    } finally {
      pending.delete(job)
    }
  }
}
