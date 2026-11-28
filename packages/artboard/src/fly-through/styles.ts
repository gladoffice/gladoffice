// SPDX-License-Identifier: Apache-2.0
// The styles that fit each fly-through kind (docs/spec/fly-through.md, 6.1): ids of the style
// catalogue (packages/stylepick/data/styles.json), the best fit first. Advice for the AI (the
// `setFlyThrough` op's description) and for template authors, never a rule. `canvas` and `space` are kinds specced
// beside the three of `FlyThroughKind`; their lines show in the op description once the kind has a name.
import type { FlyThroughKind } from '../types-fly-through'

export const FLY_THROUGH_STYLES: Record<FlyThroughKind | 'canvas' | 'space', readonly string[]> = {
  strip: ['pixel-platformer', 'pixel', 'retro-console-3d', 'flat-vector', 'bold-cartoon'],
  model: ['minimalism', 'soft-3d', 'glassmorphism', 'liquid-glass', 'product-design-sketch'],
  road: ['retro-futurism', 'synthwave', 'neon', 'cyberpunk', 'vaporwave'],
  canvas: ['isometric', 'paper-layers', 'paper-sculpture', 'editorial'],
  space: ['immersive-3d', 'soft-3d', 'clay', 'space', 'holographic'],
  fixed: ['flat-vector', 'minimalism', 'space', 'editorial'],
}
