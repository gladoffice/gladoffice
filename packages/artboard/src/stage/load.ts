// SPDX-License-Identifier: Apache-2.0
// Each stage kind loads on first use (docs/spec/slides-stage.md, 2.2 and 7).
import type { StageKind } from '../types-stage'
import type { StageKindModule } from './kind'

const loaders: Record<StageKind, () => Promise<{ kind: StageKindModule }>> = {
  strip: () => import('./strip/index'),
  model: () => import('./model/index'),
  road: () => import('./road/index'),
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
