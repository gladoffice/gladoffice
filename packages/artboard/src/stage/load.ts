// SPDX-License-Identifier: Apache-2.0
// Each stage kind loads on first use (docs/spec/slides-stage.md, 2.2 and 7).
import type { StageKind } from '../types-stage'
import type { StageKindModule } from './kind'

const loaders: Record<StageKind, () => Promise<{ kind: StageKindModule }>> = {
  strip: () => import('./strip/index'),
  // the editor redraws stale posters; the exported runtime (site/model.ts) does not
  model: () =>
    Promise.all([import('./model/index'), import('./model/layer'), import('./model/refresh')]).then(
      ([kind, layer, refresh]) => {
        layer.setStaleRefresh((stage, track) => void refresh.refreshStagePosters(stage, track))
        return kind
      },
    ),
  road: () => import('./road/index'),
  // three.js only when a space needs WebGL; the plain runtime (site/space.ts) has none
  space: () =>
    import('./space/index').then((m) => {
      m.setSpaceGl(
        () => import('./space/webgl'),
        () => import('./space/bodies/maps').then((b) => b.BODY_MAPS),
      )
      return m
    }),
  // the editor draws decorations with the SVG export; the exported runtime reads its data
  canvas: () =>
    Promise.all([import('./canvas/index'), import('./canvas/paint'), import('./canvas/art')]).then(
      ([kind, paint, art]) => {
        paint.setCanvasArt(art.canvasArt)
        return kind
      },
    ),
}

const loaded = new Map<StageKind, Promise<StageKindModule>>()

/** the kind's module, imported once */
export function loadStageKind(kind: StageKind): Promise<StageKindModule> {
  let module = loaded.get(kind)
  if (!module) {
    module = loaders[kind]().then((m) => m.kind)
    loaded.set(kind, module)
  }
  return module
}
