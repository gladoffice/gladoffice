// SPDX-License-Identifier: Apache-2.0
// The paint pack (package B): Paint bucket, Gradient, Shapes, Blur, Sharpen, Dodge, Burn
// (docs/spec/picture-editor.md, Paint tools). Each tool loads when it is first chosen
// (Full picture editor, Budgets: nothing new in the first open).
import type { Pack } from '../tools/context'
import { defineTool } from '../tools/registry'

const SHAPES = ['shapeRect', 'shapeRounded', 'shapeEllipse', 'shapePolygon', 'shapeStar', 'shapeLine', 'shapeArrow'] as const

export const paint: Pack = {
  tools: [
    defineTool('gradient', { load: () => import('../tools/gradient.svelte').then((m) => m.gradient) }),
    defineTool('bucket', { load: () => import('../tools/bucket.svelte').then((m) => m.bucket) }),
    defineTool('blur', { load: () => import('../tools/focus.svelte').then((m) => m.blur) }),
    defineTool('sharpen', { load: () => import('../tools/focus.svelte').then((m) => m.sharpen) }),
    defineTool('dodge', { load: () => import('../tools/tone.svelte').then((m) => m.dodge) }),
    defineTool('burn', { load: () => import('../tools/tone.svelte').then((m) => m.burn) }),
    ...SHAPES.map((id) => defineTool(id, { load: () => import('../tools/shapes.svelte').then((m) => m.shape(id)) })),
  ],
  commands: [],
  panels: [],
}
