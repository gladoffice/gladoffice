// SPDX-License-Identifier: Apache-2.0
// Each stage kind's side panel in Stage mode, loaded on use (docs/spec/slides-stage.md, 4).
// Props: `{ target: StageTarget; stop: string | undefined }` (the current stop's id).
import type { Component } from 'svelte'
import type { StageKind } from '../../types-stage'
import type { StageTarget } from '../../stage/edit'

type StagePanel = Component<{ target: StageTarget; stop: string | undefined }>

export const stagePanels: Record<StageKind, () => Promise<{ default: StagePanel }>> = {
  strip: () => import('./strip/Panel.svelte'),
  model: () => import('./model/Panel.svelte'),
  road: () => import('./road/Panel.svelte'),
  space: () => import('./space/Panel.svelte'),
  canvas: () => import('./canvas/Panel.svelte'),
  fixed: () => import('./fixed/Panel.svelte'),
}
