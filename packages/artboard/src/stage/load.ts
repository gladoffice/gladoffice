// SPDX-License-Identifier: Apache-2.0
// Each stage kind loads on first use (docs/spec/slides-stage.md, 2.2 and 7).
import type { StageKind } from '../types-stage'
import type { StageKindModule } from './kind'

const loaders: Record<StageKind, () => Promise<{ kind: StageKindModule }>> = {
  strip: () => import('./strip/index'),
  // the editor draws and redraws posters; the exported runtime (site/model.ts) does neither
  model: () =>
    Promise.all([
      import('./model/index'),
      import('./model/layer'),
      import('./model/refresh'),
      import('./model/poster'),
    ]).then(([kind, layer, refresh, poster]) => {
      kind.setModelPoster(poster.stagePoster)
      layer.setStaleRefresh((stage, track) => void refresh.refreshStagePosters(stage, track))
      return kind
    }),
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
  // the decorations' pictures come with ./load-art (the page's own drawing); the exported
  // runtime reads its data, and the video export's worker has no document to draw them in
  canvas: () => import('./canvas/index'),
  // its looks' pictures come with ./load-art, as a canvas's decorations do
  fixed: () => import('./fixed/index'),
}

const loaded = new Map<StageKind, Promise<StageKindModule>>()

/** the background layers' code, which the kinds take from the hook (12.3) */
let layers: Promise<void> | null = null
export const loadLayers = (): Promise<void> =>
  (layers ??= Promise.all([import('./layers/part'), import('./layers/hook')]).then(([part, hook]) =>
    hook.setLayersPart(part),
  ))

/** the kind's module, imported once, with the background layers' code */
export function loadStageKind(kind: StageKind): Promise<StageKindModule> {
  let module = loaded.get(kind)
  if (!module) {
    module = Promise.all([loaders[kind](), loadLayers()]).then(([m]) => m.kind)
    loaded.set(kind, module)
  }
  return module
}
