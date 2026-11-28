// SPDX-License-Identifier: Apache-2.0
// `@gladoffice/svg/library`: the standard rigs and their motions (docs/spec/svg-asset-library.md,
// sections 6 and 10). The rigs, the motions and their posing maths are one copy in
// `@gladoffice/artboard/rig` (the platformer fly-through poses its hero with them too). Loaded with
// the SVG editor or on use, never in an initial bundle.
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

/** The namespace of an asset's `<gladoffice:asset>` metadata element. */
export const ASSET_NAMESPACE = 'https://gladoffice.com/ns/svg-asset/1'
