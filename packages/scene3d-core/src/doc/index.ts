// SPDX-License-Identifier: Apache-2.0
/**
 * @gladoffice/scene3d-core/doc (docs/spec/scene3d.md, The document): the scene document,
 * its operations, undo, saving and opening. Runs in Node.
 */
export { LIMITS, SceneDoc, SceneOpError, USAGE as OP_USAGE, type SceneDocOptions } from './doc'
export { meshParts } from './parts'
export { previewedGeometry } from './nodes'
export { primitiveDefaults } from './primitives'
export type {
  ApplyOptions,
  BooleanMode,
  CameraProps,
  CameraType,
  LightProps,
  LightType,
  MaterialSpec,
  MeshEdit,
  MeshOp,
  NodeData,
  NodeKind,
  NodeSpec,
  PrimitiveShape,
  Recipe,
  RecipeBuilder,
  RecipeParam,
  SceneChange,
  SceneNode,
  SceneOp,
  SceneSettings,
  Vec3,
} from './types'
export type {
  AnimKey,
  AnimOp,
  AnimProperty,
  AnimTrack,
  AnimationInfo,
  ClipInfo,
  Ease,
  KeyValue,
} from '../anim/types'
