// SPDX-License-Identifier: Apache-2.0
// The paint pack (package B): Paint bucket, Gradient, Shapes, Blur, Sharpen, Dodge, Burn
// (docs/spec/image-editor.md, Paint tools). Each tool loads when it is first chosen
// (Full image editor, Budgets: nothing new in the first open).
import type { Pack } from '../tools/context'
import { defineTool } from '../tools/registry'
import { onUse } from './load'

const SHAPES = [
  'shapeRect',
  'shapeRounded',
  'shapeEllipse',
  'shapePolygon',
  'shapeStar',
  'shapeLine',
  'shapeArrow',
] as const

export const paint: Pack = {
  tools: [
    defineTool('gradient', { load: () => onUse().then((m) => m.gradient()) }),
    defineTool('bucket', { load: () => onUse().then((m) => m.bucket()) }),
    defineTool('blur', { load: () => onUse().then(async (m) => (await m.focus()).blur) }),
    defineTool('sharpen', { load: () => onUse().then(async (m) => (await m.focus()).sharpen) }),
    defineTool('dodge', { load: () => onUse().then(async (m) => (await m.tone()).dodge) }),
    defineTool('burn', { load: () => onUse().then(async (m) => (await m.tone()).burn) }),
    ...SHAPES.map((id) =>
      defineTool(id, { load: () => onUse().then(async (m) => (await m.shapes()).shape(id)) }),
    ),
  ],
  commands: [],
  panels: [],
}
