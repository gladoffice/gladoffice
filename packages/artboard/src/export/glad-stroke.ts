// SPDX-License-Identifier: Apache-2.0
/**
 * The stroke fields of a shape or line as the .glad reader takes them: a field that is not
 * well-formed is dropped, so a file never crashes the canvas (docs/spec/editors/design.md,
 * The .glad file). A dash is `{ preset, values }`, which the renderers read as it is.
 */
import { STROKE_KINDS, STROKE_PARAMS, type CanvasElement } from '../types'
import { isFiniteNumber } from './glad-strict'

const STROKE_KIND_SET = new Set<unknown>(STROKE_KINDS)
const COMPOUNDS = new Set<unknown>(['dbl', 'thickThin', 'thinThick', 'tri'])

/** PowerPoint's dash presets: dash and gap lengths in stroke widths (a `strokeDash`'s `values`) */
const DASH_PRESETS: Record<string, number[]> = {
  dot: [1, 3],
  sysDot: [1, 1],
  dash: [4, 3],
  sysDash: [3, 1],
  lgDash: [8, 3],
  dashDot: [4, 3, 1, 3],
  sysDashDot: [3, 1, 1, 1],
  lgDashDot: [8, 3, 1, 3],
  dashDotDot: [4, 3, 1, 3, 1, 3],
  lgDashDotDot: [8, 3, 1, 3, 1, 3],
  sysDashDotDot: [3, 1, 1, 1, 1, 1],
}

/** a drawn line's parameters: all five, each 0–1 */
function validStrokeParams(v: unknown): boolean {
  if (typeof v !== 'object' || v === null) return false
  const p = v as Record<string, unknown>
  return STROKE_PARAMS.every((k) => isFiniteNumber(p[k]) && p[k] >= 0 && p[k] <= 1)
}

/**
 * A dash that is a preset's name alone ("dash") reads as that preset (an unknown name as the
 * plain dash; "solid", PowerPoint's name for no dash, as none); anything else that is not the
 * object form is dropped.
 */
function sanitizeStrokeDash(e: { strokeDash?: unknown }) {
  const d = e.strokeDash
  if (d === undefined) return
  const o = d as { preset?: unknown; values?: unknown } | null
  if (
    typeof o?.preset === 'string' &&
    Array.isArray(o.values) &&
    o.values.length > 0 &&
    o.values.every((v) => isFiniteNumber(v) && v >= 0)
  )
    return
  if (typeof d === 'string' && d !== 'solid') {
    const known = Object.hasOwn(DASH_PRESETS, d)
    e.strokeDash = { preset: known ? d : 'dash', values: [...DASH_PRESETS[known ? d : 'dash']] }
  } else delete e.strokeDash
}

/** the stroke fields of a shape or line that are not well-formed are dropped */
export function sanitizeStroke(el: Extract<CanvasElement, { type: 'shape' | 'line' }>) {
  if (el.strokeCompound !== undefined && !COMPOUNDS.has(el.strokeCompound)) delete el.strokeCompound
  if (el.strokeKind !== undefined && !STROKE_KIND_SET.has(el.strokeKind)) delete el.strokeKind
  if (el.strokeParams !== undefined && !validStrokeParams(el.strokeParams)) delete el.strokeParams
  if (el.strokePasses !== undefined && el.strokePasses !== 2) delete el.strokePasses
  sanitizeStrokeDash(el)
}
