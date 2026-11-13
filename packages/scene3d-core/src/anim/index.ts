// SPDX-License-Identifier: Apache-2.0
/**
 * @gladoffice/scene3d-core/anim (docs/spec/scene3d.md, Phase 2: animation): playing a scene
 * document's animation. The clips, tracks and keys live in the document (`./doc`: the
 * operations `key`, `unkey`, `retime`, `clip`, `clipRemove`, `duration` and
 * `describeAnimation()`). No DOM except `animationFrames`.
 */
export { Player, animationFrames } from './player'
export {
  ANIM_LIMITS,
  FRAME_RATES,
  type AnimKey,
  type AnimOp,
  type AnimProperty,
  type AnimTrack,
  type AnimationInfo,
  type ClipInfo,
  type Ease,
  type KeyValue,
} from './types'
