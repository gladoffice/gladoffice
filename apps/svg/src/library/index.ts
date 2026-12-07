// SPDX-License-Identifier: Apache-2.0
// `@gladoffice/svg/library`: the standard rigs and their motions (docs/spec/svg-asset-library.md,
// sections 6 and 10). The rigs, the motions and their posing maths are one copy in
// `@gladoffice/artboard/rig` (the platformer fly-through poses its hero with them too). Loaded on
// use, never in an initial bundle or the editor's first open (namespace.ts).
export type {
  Motion,
  MotionKey,
  MotionLibrary,
  PoseValues,
  Rig,
  RigBone,
  RigIk,
  RigPose,
} from '@gladoffice/artboard/rig'
export { MOTIONS, RIGS } from '@gladoffice/artboard/rig/library'
export { ASSET_NAMESPACE } from './namespace'
