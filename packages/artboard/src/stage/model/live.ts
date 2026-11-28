// SPDX-License-Identifier: Apache-2.0
// The 3D object playing a move (docs/spec/slides-stage.md, 3.2 and 9.8): drawn by the space
// engine's WebGL part (`../space/webgl`) as a space of one object seen from the 3D object's
// fixed camera, each pose on the frame turned into the object's world pose (`worldPose`), lit
// and toned as posters are. three.js loads with this module only (`import()` in layer.ts and
// PageObject.svelte). The GLB is read with three's plain GLTFLoader, as the website 3D viewer
// reads it: this module is in an exported page's stage runtime, where no decoder files are
// written, so a compressed model fails here and its posters stand in (5).
import { glbBytes } from '@gladoffice/scene3d-core/embed'
import type { ModelStage } from '../../types-stage'
import type { Track } from '../track'
import { MODEL_OBJECT, spaceOfModel, worldPose } from '../space/from-model'
import { spaceGl } from '../space/webgl'
import type { MovingPose } from './motion'

export interface StageLive {
  draw(pose: MovingPose): void
  dispose(): void
}

/** A live view of the stage's object filling `host`. */
export async function stageLive(
  host: HTMLElement,
  stage: ModelStage,
  frame: { width: number; height: number },
  opts: { pixelRatio: number; seed: number },
): Promise<StageLive> {
  if (!glbBytes(stage.src)) throw new Error('The 3D object is not a GLB.')
  // one stop: the camera is the same at every stop
  const one: Track = {
    kind: 'model',
    width: frame.width,
    height: frame.height,
    length: 0,
    stops: [{ id: 'stop', index: 0, at: 0, gap: 0, duration: 0, ease: 'linear', stop: {} }],
  }
  const space = spaceOfModel({ ...stage, seed: opts.seed }, one)
  const gl = await spaceGl(host, space.stage, space.track, frame, {
    pixelRatio: opts.pixelRatio,
    light: false,
  })
  if (!gl.has(MODEL_OBJECT)) {
    gl.dispose()
    throw new Error('The 3D object did not load.')
  }
  return {
    draw: (pose) => gl.draw(0, { poses: { [MODEL_OBJECT]: worldPose(stage, pose, frame) } }),
    dispose: () => gl.dispose(),
  }
}
