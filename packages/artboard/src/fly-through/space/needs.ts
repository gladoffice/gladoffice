// SPDX-License-Identifier: Apache-2.0
// Which runtime a fly-through needs (docs/spec/fly-through.md, 9.7): a space with 3D objects or a
// WebGL environment needs three.js (`fly-through-space-3d.js`); one of boards and a light field does
// not (`fly-through-space.js`). Tiny and pure: the exports read it without loading the kind.
import type { SpaceFlyThrough, FlyThrough, FlyThroughKind } from '../../types-fly-through'
import { slidesOf } from '../slides'
import { drawnLayers } from '../layers/fit'

/** a runtime's name: `js/fly-through-<name>.js`; `layers` runs before a kind's (12.6) */
export type FlyThroughRuntime = FlyThroughKind | 'space-3d' | 'layers'

/** Layers register first, then the foreground canvas, then the world. */
export const flyThroughRuntimeOrder = (name: FlyThroughRuntime): number =>
  name === 'layers' ? 0 : name === 'canvas' ? 1 : 2

export function flyThroughRuntimes(flyThrough: FlyThrough): FlyThroughRuntime[] {
  return [
    ...(needsLayersRuntime(flyThrough) ? (['layers'] as const) : []),
    ...(slidesOf(flyThrough) === 'canvas' ? (['canvas'] as const) : []),
    flyThroughRuntime(flyThrough),
  ]
}

/**
 * whether a page needs `js/fly-through-layers.js` before its kind's runtime: a fly-through with layers of
 * a kind that takes their code from the hook (the platformer carries its own, 12.3)
 */
export const needsLayersRuntime = (flyThrough: FlyThrough) =>
  !!drawnLayers(flyThrough)?.length && flyThrough.kind !== 'strip'

/** whether a space draws anything with WebGL */
export function spaceNeedsGl(flyThrough: SpaceFlyThrough): boolean {
  const env = flyThrough.environment
  return !!(flyThrough.objects?.length || env?.sky || env?.stars || env?.clouds?.length || env?.fog)
}

/** the runtime that plays `fly-through` */
export const flyThroughRuntime = (flyThrough: FlyThrough): FlyThroughRuntime =>
  flyThrough.kind === 'space' && spaceNeedsGl(flyThrough) ? 'space-3d' : flyThrough.kind
