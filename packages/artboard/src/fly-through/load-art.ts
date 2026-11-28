// SPDX-License-Identifier: Apache-2.0
// A fly-through kind for the page's own drawing (the editor, Present, its stills and print): the
// canvas kind comes with its decorations' pictures (`./canvas/art`, the SVG export, which
// measures text with a component). The video export's worker loads the kinds without them
// (`./load`): it has no document, and its bundle has no components (docs/spec/fly-through.md, 10.4).
import type { FlyThroughKind } from '../types-fly-through'
import type { FlyThroughKindModule } from './kind'
import { loadFlyThroughKind } from './load'

/** the kind's module; the canvas and fixed kinds with their pictures set (10.4, 13.4) */
export async function loadFlyThroughKindWithArt(
  kind: FlyThroughKind,
): Promise<FlyThroughKindModule> {
  if (kind !== 'canvas' && kind !== 'fixed') return loadFlyThroughKind(kind)
  const [module, paint, art] = await Promise.all([
    loadFlyThroughKind(kind),
    import('./canvas/paint'),
    import('./canvas/art'),
  ])
  paint.setCanvasArt(art.canvasArt)
  return module
}
