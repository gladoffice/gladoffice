// SPDX-License-Identifier: Apache-2.0
// A stage kind for the page's own drawing (the editor, Present, its stills and print): the
// canvas kind comes with its decorations' pictures (`./canvas/art`, the SVG export, which
// measures text with a component). The video export's worker loads the kinds without them
// (`./load`): it has no document, and its bundle has no components (docs/spec/slides-stage.md, 10.4).
import type { StageKind } from '../types-stage'
import type { StageKindModule } from './kind'
import { loadStageKind } from './load'

/** the kind's module; the canvas and fixed kinds with their pictures set (10.4, 12.4) */
export async function loadStageKindWithArt(kind: StageKind): Promise<StageKindModule> {
  if (kind !== 'canvas' && kind !== 'fixed') return loadStageKind(kind)
  const [module, paint, art] = await Promise.all([
    loadStageKind(kind),
    import('./canvas/paint'),
    import('./canvas/art'),
  ])
  paint.setCanvasArt(art.canvasArt)
  return module
}
