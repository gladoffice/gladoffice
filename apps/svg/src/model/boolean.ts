// SPDX-License-Identifier: Apache-2.0
/**
 * The boolean ops and the layer types they combine (docs/spec/svg-editor.md, Boolean
 * operations): one list for the Edit menu (`store/boolean-actions.ts`) and the AI op
 * (`agent/boolean.ts`, which stays out of the editor's first chunk).
 */
import type { EllipseNode, PathNode, PolygonNode, RectNode, SceneNode, ShapeNode } from './types'

export type BooleanMode = 'union' | 'subtract' | 'intersect' | 'exclude'
/** The order of the menu items and buttons. */
export const BOOLEAN_MODES: readonly BooleanMode[] = ['union', 'subtract', 'intersect', 'exclude']

export type CombinableNode = RectNode | EllipseNode | PolygonNode | PathNode | ShapeNode

/** Lines (no area), groups, text, images and kept markup are not combined. */
const COMBINABLE = new Set<SceneNode['type']>(['rect', 'ellipse', 'polygon', 'path', 'shape'])

/** True when a boolean op can combine `node`. */
export function isCombinable(node: SceneNode): node is CombinableNode {
  return COMBINABLE.has(node.type)
}
