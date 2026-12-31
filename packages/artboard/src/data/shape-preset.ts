// SPDX-License-Identifier: Apache-2.0
// Which PowerPoint preset a shape is saved as, and the part of its box PowerPoint lays its text
// out in (docs/spec/pptx-mapping.md, Decisions 6).
import type { ShapeElement } from '../types'
import { ADJUSTABLE, adjustmentsOf } from './adjust'
import { presetTextRect } from './ooxml-geometry'
import { OOXML_SHAPES } from './ooxml-shapes'
import { shapeById } from './shapes'

interface Preset {
  kind: string
  adjustments?: Record<string, number>
}

/** Only shapes that look the same at any aspect map to presets; the rest are freeforms. */
const PRESETS: Record<string, Preset> = {
  rect: { kind: 'rect' },
  circle: { kind: 'ellipse' },
  triangle: { kind: 'triangle' },
  'right-triangle': { kind: 'rtTriangle' },
  diamond: { kind: 'diamond' },
  pill: { kind: 'roundRect', adjustments: { adj: 50000 } },
}

/** a PowerPoint preset the library draws from its definition saves as that preset */
const presetOf = (shapeId: string) => {
  const kind = shapeById(shapeId).preset
  return kind ? { kind } : undefined
}

/** The preset a library shape writes, with its yellow-handle values; none: a freeform. */
export function presetFor(shapeId: string, adjust?: Record<string, number>): Preset | undefined {
  // a plain rounded rectangle saves as the corners it draws (adjust.ts, `plain`)
  const adjustable = ADJUSTABLE[shapeId]
  return adjustable && (adjust || adjustable.plain)
    ? { kind: adjustable.preset, adjustments: adjustmentsOf(shapeId, adjust)! }
    : (PRESETS[shapeId] ?? presetOf(shapeId))
}

/** The text rectangle of a preset at a size, in px of its box; none: the whole box. */
export function textRectOf(
  preset: string,
  width: number,
  height: number,
  adjust?: Record<string, number>,
) {
  const def = OOXML_SHAPES[preset]
  return def && presetTextRect(def, width, height, adjust)
}

/** The same of a shape as it is saved. */
export function shapeTextRect(shape: ShapeElement) {
  const preset = shape.path ? undefined : presetFor(shape.shapeId, shape.adjust)
  return preset && textRectOf(preset.kind, shape.width, shape.height, preset.adjustments)
}
