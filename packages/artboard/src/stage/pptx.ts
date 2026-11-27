// SPDX-License-Identifier: Apache-2.0
// A deck with a continuous stage as PowerPoint (docs/spec/slides-stage.md, 5): a copy of the
// document in which every slide carries its stop's still as its background picture and the
// transition that maps (a strip a push from the right, a road a zoom); a 3D object becomes a
// 3D model on every slide with Morph (`withStageModels`); a canvas's plane is one picture that
// Morph pans and zooms (`withCanvasPlane`). The deck's own stage is left out.
import type { ArtboardDocument } from '../types'
import { stageStops } from './edit'
import { withStageModels } from './model/pptx'
import { withCanvasPlane } from './canvas/pptx'
import { pageShot } from './shot'
import { withStill } from './still'
import { stageTrack } from './track'

/** the deck as PowerPoint draws it; the document itself when it has no stage */
export async function withStagePptx(doc: ArtboardDocument): Promise<ArtboardDocument> {
  const stage = doc.stage
  if (!stage || doc.kind !== 'deck') return doc
  const { stage: _stage, ...rest } = doc
  const frame = { width: doc.width, height: doc.height }
  if (stage.kind === 'model')
    return withStageModels(rest, stage, stageTrack(stage, stageStops(doc), frame))
  const track = stageTrack(stage, stageStops(doc), frame)
  if (stage.kind === 'canvas') return withCanvasPlane(rest, stage, track)
  const pages = await Promise.all(
    doc.pages.map(async (page) => {
      const shot = pageShot(doc, page, 'still')
      if (!shot) return page
      const { still } = await withStill(shot, frame)
      const stop = track.stops[shot.t]
      // the stage's move replaces the slide's own transition
      const { transition: _own, ...base } = page
      return {
        ...base,
        backgroundImage: { src: still!, mode: 'stretch' as const },
        // the move arriving at this slide; the first slide has none
        ...(stop && stop.index > 0
          ? {
              transition: {
                effect: stage.kind === 'strip' ? ('push' as const) : ('zoom' as const),
                duration: stop.duration,
              },
            }
          : {}),
      }
    }),
  )
  return { ...rest, pages }
}
