// SPDX-License-Identifier: Apache-2.0
/**
 * The brush's fields in one table (docs/spec/image-editor.md, Brush options UI › Brush
 * settings, One table): the options bar, the Brush settings panel, the `brush`, `eraser` and
 * `smudge` ops' fields and ranges and the guide's field list are all made from it, so a
 * label and its op field cannot drift. Values are in the op's units (percent, degrees, px);
 * `strokeLook` turns them into the engine's.
 */
import type { Dynamics, Tip, TipShape } from '../paint'
import { TIP_SHAPES } from '../paint'
import type { Key } from '../i18n'
import type { LateKey } from '../late/strings.svelte'

export type BrushTool = 'brush' | 'eraser' | 'smudge'
/** the panel's sections in their order; later batches add dynamics, texture, ink and wet */
export const SECTIONS = ['tip', 'shape'] as const
export type Section = (typeof SECTIONS)[number]

interface Common {
  /** the op's field: a name, or `group.name` inside the op's `tip` or `dynamics` object */
  path: string
  tools: readonly BrushTool[]
  /** what the guide says beyond the label, range and default */
  description: string
}
type Value =
  | { type: 'number'; min: number; max: number; unit: '%' | 'px' | '°'; default: number }
  | { type: 'enum'; values: readonly string[]; default: string }
  | { type: 'boolean'; default: boolean }
type Control = 'slider' | 'tiles' | 'dial' | 'checkbox' | 'number'
export type BrushField = Common &
  Value &
  (
    | { section: 'bar'; label: Key; control: 'slider' }
    | { section: Section; label: LateKey; control: Control }
  )

const ALL: readonly BrushTool[] = ['brush', 'eraser', 'smudge']

export const BRUSH_FIELDS: readonly BrushField[] = [
  {
    path: 'size',
    label: 'size',
    section: 'bar',
    control: 'slider',
    tools: ALL,
    type: 'number',
    min: 1,
    max: 300,
    unit: 'px',
    default: 16,
    description: 'the diameter',
  },
  {
    path: 'opacity',
    label: 'opacity',
    section: 'bar',
    control: 'slider',
    tools: ['brush', 'eraser'],
    type: 'number',
    min: 1,
    max: 100,
    unit: '%',
    default: 100,
    description: 'the most the stroke covers, however often it crosses itself',
  },
  // on the bar until Flow takes its place (batch 2), then in Brush settings › Tip
  {
    path: 'hardness',
    label: 'hardness',
    section: 'bar',
    control: 'slider',
    tools: ALL,
    type: 'number',
    min: 0,
    max: 100,
    unit: '%',
    default: 70,
    description: 'the share of the radius at full strength',
  },
  {
    path: 'strength',
    label: 'strength',
    section: 'bar',
    control: 'slider',
    tools: ['smudge'],
    type: 'number',
    min: 1,
    max: 100,
    unit: '%',
    default: 60,
    description: 'how much of the colour the stroke carries along',
  },
  {
    path: 'tip.shape',
    label: 'brushTip',
    section: 'tip',
    control: 'tiles',
    tools: ALL,
    type: 'enum',
    values: TIP_SHAPES,
    default: 'round',
    description:
      'round (a circle or ellipse), flat (a chisel: a rectangle with rounded corners) or bristle (the flat tip in streaks along the stroke)',
  },
  {
    path: 'tip.roundness',
    label: 'tipRoundness',
    section: 'shape',
    control: 'slider',
    tools: ALL,
    type: 'number',
    min: 1,
    max: 100,
    unit: '%',
    default: 100,
    description: "the tip's short axis over its long one",
  },
  {
    path: 'tip.angle',
    label: 'tipAngle',
    section: 'shape',
    control: 'dial',
    tools: ALL,
    type: 'number',
    min: -180,
    max: 180,
    unit: '°',
    default: 0,
    description: "clockwise from the x axis to the tip's long axis",
  },
  {
    path: 'tip.angleFollowsStroke',
    label: 'tipFollowStroke',
    section: 'shape',
    control: 'checkbox',
    tools: ALL,
    type: 'boolean',
    default: false,
    description:
      "the angle is measured from the stroke's direction (90: a flat tip's full width along any curve)",
  },
  {
    path: 'dynamics.taperStart',
    label: 'taperStart',
    section: 'shape',
    control: 'number',
    tools: ALL,
    type: 'number',
    min: 0,
    max: 1000,
    unit: 'px',
    default: 0,
    description: 'the way over which the size grows from a point',
  },
  {
    path: 'dynamics.taperEnd',
    label: 'taperEnd',
    section: 'shape',
    control: 'number',
    tools: ALL,
    type: 'number',
    min: 0,
    max: 1000,
    unit: 'px',
    default: 0,
    description: 'the way over which the size shrinks to a point at the end',
  },
]

/** a brush's values as an op names them: the bar's fields and the `tip` and `dynamics` objects */
export interface BrushValues {
  size: number
  opacity: number
  hardness: number
  strength: number
  tip: { shape: TipShape; roundness: number; angle: number; angleFollowsStroke: boolean }
  dynamics: { taperStart: number; taperEnd: number }
}

/** a field's value in `values` (by its path) */
export function valueAt(values: object, path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], values)
}

/** sets a field's value in `values` (by its path) */
export function setValueAt(values: object, path: string, value: unknown): void {
  const keys = path.split('.')
  const last = keys.pop()!
  const owner = keys.reduce<Record<string, unknown>>(
    (o, k) => o[k] as Record<string, unknown>,
    values as Record<string, unknown>,
  )
  owner[last] = value
}

/** every field at its default */
export function brushDefaults(): BrushValues {
  const values = { tip: {}, dynamics: {} } as BrushValues
  for (const f of BRUSH_FIELDS) setValueAt(values, f.path, f.default)
  return values
}

/** an op's or the panel's `tip` and `dynamics` in the engine's units (roundness a fraction) */
export function strokeLook(values: { tip?: unknown; dynamics?: unknown }): {
  tip?: Partial<Tip>
  dynamics?: Partial<Dynamics>
} {
  const tip = values.tip as Partial<Tip> | undefined
  return {
    tip: tip && {
      ...tip,
      ...(tip.roundness === undefined ? {} : { roundness: tip.roundness / 100 }),
    },
    dynamics: values.dynamics as Partial<Dynamics> | undefined,
  }
}
