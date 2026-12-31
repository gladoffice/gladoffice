// SPDX-License-Identifier: Apache-2.0
/**
 * The parts only some layers or the Node tool need, one lazy chunk loaded with the first of
 * them (`handleKit`, `lazy-parts.ts`; docs/spec/svg-editor.md, Lazy): the rectangle's and the
 * ellipse's own handles (where they are, what a drag does, their overlay) with the Properties
 * section Rectangle or Ellipse (Shape handles), the Node tool's points on the canvas and its
 * Properties › Path with Edit's path operations (Node editing), a gradient fill's handles (Gradient handles), the bones on
 * the canvas and the edits the Bone tool, Delete and Properties make to them (svg-bones.md,
 * Editing), a line's or a path's markers, an embedded HTML layer's section, and Properties'
 * Effects, font field and dropdowns, the artboards' names and a drag's snap lines (any selection; out of the first open, quality.md, Budgets).
 */
export { default as LazySelect } from '@gladoffice/ui/svelte/LazySelect.svelte'
export { default as EffectsSection } from '../components/PropertiesPanel/EffectsSection.svelte'
export { default as FontField } from '../components/PropertiesPanel/FontField.svelte'
export { default as ArtboardOverlay } from '../components/CanvasStage/ArtboardOverlay.svelte'
export { default as SnapGuides } from '../components/CanvasStage/SnapGuides.svelte'
export { default as BoneOverlay } from '../components/CanvasStage/BoneOverlay.svelte'
export {
  addBoneByDrag,
  deleteBone,
  moveBonePivot,
  rotateBoneToward,
  setNodesBone,
  toggleBendBone,
} from '../store/bone-actions'
export { default as GradientHandles } from '../components/CanvasStage/GradientHandles.svelte'
export { dragShapeHandle, pickHandle, shapeHandles } from '../model/shape-handles'
export { default as NodeEditOverlay } from '../components/CanvasStage/NodeEditOverlay.svelte'
export { default as ShapeHandlesOverlay } from '../components/CanvasStage/ShapeHandlesOverlay.svelte'
export { default as ForeignSection } from '../components/PropertiesPanel/ForeignSection.svelte'
export { default as MarkerFields } from '../components/PropertiesPanel/MarkerFields.svelte'
export { reverseSelectedPaths, simplifySelectedPaths } from '../store/path-ops-actions'
export { default as PathSection } from '../components/PropertiesPanel/PathSection.svelte'
export { default as ShapeSection } from '../components/PropertiesPanel/ShapeSection.svelte'
