// SPDX-License-Identifier: Apache-2.0
/**
 * @gladoffice/scene3d-core/agent (docs/spec/scene3d.md, AI and outside agents): the
 * operation catalog, the guide, reading, applying and checking a scene for a model, and the
 * editor's agent surface without its UI. DOM-free; runs in Node (the CLI).
 */
export {
  SCENE_OP_NAMES,
  sceneGroupOps,
  sceneOpCatalogBody,
  sceneOpSchema,
  sceneUsage,
  type SceneOpGroup,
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
  sceneAnimationGuide,
  sceneModellingGuide,
  sceneGuide,
  sceneGuideIndex,
  sceneGuideTopics,
  sceneOpsGuide,
  type RecipeLoader,
  type RecipeSource,
  type SceneGuideTopic,
} from './guide'
export {
  LIBRARY_NOT_INSTALLED,
  LIBRARY_SEARCH_LIMIT,
  LIBRARY_SEARCH_SCHEMA,
  librarySearch,
  type ModelLibrary,
  type ModelLibraryHit,
} from './library'
export {
  READ_NODE_LIMIT,
  readScene,
  type ReadAnimation,
  type ReadClip,
  type ReadExtent,
  type ReadNode,
  type ReadOptions,
  type ReadTrack,
  type SceneRead,
} from './read'
export {
  createSceneAgentSurface,
  removedNodes,
  renderRequest,
  SCENE_SYSTEM_PROMPT,
  sceneTools,
  stepSummary,
  type RenderRequest,
  type SceneAgentHooks,
} from './surface'
