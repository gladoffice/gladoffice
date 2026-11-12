// SPDX-License-Identifier: Apache-2.0
/**
 * @gladoffice/scene3d-core/agent (docs/spec/scene3d.md, AI and outside agents): the
 * operation catalog, the guide, reading, applying and checking a scene for a model, and the
 * editor's agent surface without its UI. DOM-free; runs in Node (the CLI).
 */
export {
  SCENE_OP_NAMES,
  sceneOpCatalogBody,
  sceneOpSchema,
  sceneUsage,
  type SceneOpName,
} from './catalog'
export { applyOps, type ApplyOptions, type ApplyResult } from './apply'
export {
  checkScene,
  HEAVY_TRIANGLES,
  SCENE_CHECKS,
  type SceneIssue,
  type SceneIssueCode,
} from './check'
export {
  defaultRecipes,
  galleryGuideText,
  recipeGuideText,
  SCENE_GUIDE_TOPICS,
  sceneGuide,
  sceneGuideIndex,
  sceneGuideTopics,
  sceneOpsGuide,
  type RecipeLoader,
  type RecipeSource,
  type SceneGuideTopic,
} from './guide'
export { READ_NODE_LIMIT, readScene, type ReadNode, type ReadOptions, type SceneRead } from './read'
export {
  createSceneAgentSurface,
  removedNodes,
  SCENE_SYSTEM_PROMPT,
  sceneTools,
  stepSummary,
  type SceneAgentHooks,
} from './surface'
