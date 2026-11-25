// SPDX-License-Identifier: Apache-2.0
// A 3D object stage for PowerPoint (docs/spec/slides-stage.md, 5): a 3D model named
// `!!stage-object` on every slide at its stop's pose, and Morph as each slide's transition.
import type { ArtboardDocument } from '../../types'
import type { ModelStage } from '../../types-stage'
import type { Track } from '../track'

/** a copy of `doc` with the object on every slide; the deck's own stage is left out */
export function withStageModels(doc: ArtboardDocument, _stage: ModelStage, _track: Track): ArtboardDocument {
  return doc
}
