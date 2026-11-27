// SPDX-License-Identifier: Apache-2.0
// Which runtime a stage needs (docs/spec/slides-stage.md, 9.7): a space with 3D objects or a
// WebGL environment needs three.js (`stage-space-3d.js`); one of boards and a light field does
// not (`stage-space.js`). Tiny and pure: the exports read it without loading the kind.
import type { SpaceStage, Stage, StageKind } from '../../types-stage'

/** a runtime's name: `js/stage-<name>.js` */
export type StageRuntime = StageKind | 'space-3d'

/** whether a space draws anything with WebGL */
export function spaceNeedsGl(stage: SpaceStage): boolean {
  const env = stage.environment
  return !!(stage.objects?.length || env?.sky || env?.stars || env?.clouds?.length || env?.fog)
}

/** the runtime that plays `stage` */
export const stageRuntime = (stage: Stage): StageRuntime =>
  stage.kind === 'space' && spaceNeedsGl(stage) ? 'space-3d' : stage.kind
