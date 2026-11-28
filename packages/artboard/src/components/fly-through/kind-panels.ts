// SPDX-License-Identifier: Apache-2.0
// Each fly-through kind's side panel in Fly-through mode, loaded on use (docs/spec/fly-through.md, 4).
// Props: `{ target: FlyThroughTarget; stop: string | undefined }` (the current stop's id).
import type { Component } from 'svelte'
import type { FlyThroughKind } from '../../types-fly-through'
import type { FlyThroughTarget } from '../../fly-through/edit'

type FlyThroughPanel = Component<{ target: FlyThroughTarget; stop: string | undefined }>

export const flyThroughPanels: Record<FlyThroughKind, () => Promise<{ default: FlyThroughPanel }>> =
  {
    strip: () => import('./strip/Panel.svelte'),
    model: () => import('./model/Panel.svelte'),
    road: () => import('./road/Panel.svelte'),
    space: () => import('./space/Panel.svelte'),
    canvas: () => import('./canvas/Panel.svelte'),
    fixed: () => import('./fixed/Panel.svelte'),
  }
