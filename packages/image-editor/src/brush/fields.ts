// SPDX-License-Identifier: Apache-2.0
// The brush's fields in one table (docs/spec/image-editor.md, Brush options UI › One table):
// the Brush settings panel, the ops' validation, the presets' check and the agent guide are
// all made from it, so a label and its op field cannot drift. Values are in the ops' units
// (%, px, degrees); the engine's pure functions take shares, converted where a stroke starts.
import { PRESSURE_SHAPES } from './curve'
import { PAPER_IDS, TIP_IDS } from './media'

export type BrushTool = 'brush' | 'eraser' | 'smudge'
export type Section = 'bar' | 'tip' | 'shape' | 'dynamics' | 'texture' | 'ink' | 'wet'

interface Common {
  /** the op field, dotted for a nested one */
  path: string
  /** English label (the late dictionary's words in batch 2a) */
  label: string
  section: Section
  tools: readonly BrushTool[]
  /** the batch that brings the field: a field shows only once its batch has landed */
  batch: 1 | 2 | 3
}
export type Field = Common &
  (
    | {
        kind: 'number'
        min: number
        max: number
        unit: '%' | 'px' | '°'
        default: number
        control: 'slider' | 'number' | 'dial'
      }
    | { kind: 'enum'; values: readonly string[]; default: string; control: 'tiles' | 'shapes' }
    | { kind: 'boolean'; default: boolean; control: 'checkbox' }
  )

const ALL: readonly BrushTool[] = ['brush', 'eraser', 'smudge']
const PAINT: readonly BrushTool[] = ['brush', 'eraser']
const pct = (
  path: string,
  label: string,
  section: Section,
  def: number,
  tools = ALL,
  batch: 1 | 2 | 3 = 2,
  min = 0,
): Field => ({
  path,
  label,
  section,
  tools,
  batch,
  kind: 'number',
  min,
  max: 100,
  unit: '%',
  default: def,
  control: 'slider',
})

export const BRUSH_FIELDS: readonly Field[] = [
  {
    path: 'size',
    label: 'Size',
    section: 'bar',
    tools: ALL,
    batch: 1,
    kind: 'number',
    min: 1,
    max: 300,
    unit: 'px',
    default: 16,
    control: 'slider',
  },
  pct('opacity', 'Opacity', 'bar', 100, PAINT, 1, 1),
  pct('flow', 'Flow', 'bar', 100, PAINT, 2, 1),
  pct('strength', 'Strength', 'bar', 60, ['smudge'], 1, 1),
  {
    path: 'tip.shape',
    label: 'Tip',
    section: 'tip',
    tools: ALL,
    batch: 1,
    kind: 'enum',
    values: ['round', 'flat', 'bristle', ...TIP_IDS],
    default: 'round',
    control: 'tiles',
  },
  pct('hardness', 'Hardness', 'tip', 70, ALL, 1),
  pct('tip.roundness', 'Roundness', 'shape', 100, ALL, 1, 1),
  {
    path: 'tip.angle',
    label: 'Angle',
    section: 'shape',
    tools: ALL,
    batch: 1,
    kind: 'number',
    min: -180,
    max: 180,
    unit: '°',
    default: 0,
    control: 'dial',
  },
  {
    path: 'tip.angleFollowsStroke',
    label: 'Follow stroke',
    section: 'shape',
    tools: ALL,
    batch: 1,
    kind: 'boolean',
    default: false,
    control: 'checkbox',
  },
  {
    path: 'dynamics.taperStart',
    label: 'Taper start',
    section: 'shape',
    tools: ALL,
    batch: 1,
    kind: 'number',
    min: 0,
    max: 1000,
    unit: 'px',
    default: 0,
    control: 'number',
  },
  {
    path: 'dynamics.taperEnd',
    label: 'Taper end',
    section: 'shape',
    tools: ALL,
    batch: 1,
    kind: 'number',
    min: 0,
    max: 1000,
    unit: 'px',
    default: 0,
    control: 'number',
  },
  {
    path: 'dynamics.sizeCurve',
    label: 'Pressure › Size',
    section: 'dynamics',
    tools: ALL,
    batch: 2,
    kind: 'enum',
    values: PRESSURE_SHAPES,
    default: 'linear',
    control: 'shapes',
  },
  pct('dynamics.sizeMin', 'Smallest size', 'dynamics', 0),
  {
    path: 'dynamics.flowCurve',
    label: 'Pressure › Flow',
    section: 'dynamics',
    tools: ALL,
    batch: 2,
    kind: 'enum',
    values: PRESSURE_SHAPES,
    default: 'off',
    control: 'shapes',
  },
  pct('dynamics.flowMin', 'Least flow', 'dynamics', 0),
  pct('dynamics.scatter', 'Scatter', 'dynamics', 0),
  pct('dynamics.sizeJitter', 'Size jitter', 'dynamics', 0),
  {
    path: 'dynamics.angleJitter',
    label: 'Angle jitter',
    section: 'dynamics',
    tools: ALL,
    batch: 2,
    kind: 'number',
    min: 0,
    max: 180,
    unit: '°',
    default: 0,
    control: 'slider',
  },
  {
    path: 'texture.paper',
    label: 'Paper',
    section: 'texture',
    tools: PAINT,
    batch: 2,
    kind: 'enum',
    values: PAPER_IDS,
    default: 'smooth',
    control: 'tiles',
  },
  pct('texture.grain', 'Grain', 'texture', 0, PAINT),
  pct('ink.load', 'Ink load', 'ink', 100, ['brush'], 2, 1),
  pct('ink.depletion', 'Runs dry', 'ink', 0, ['brush']),
  pct('wet.wetness', 'Wetness', 'wet', 0, ['brush'], 3),
  pct('wet.pickup', 'Pickup', 'wet', 0, ['brush'], 3),
  pct('wet.edgeDarkening', 'Edge darkening', 'wet', 0, ['brush'], 3),
  pct('wet.granulation', 'Granulation', 'wet', 0, ['brush'], 3),
]

/** the value at `path` of a brush's values (a preset's or an op's), else the field's default */
export function fieldValue(values: object, path: string): number | string | boolean {
  let at: unknown = values
  for (const key of path.split('.')) at = (at as Record<string, unknown> | undefined)?.[key]
  if (at !== undefined) return at as number | string | boolean
  const field = BRUSH_FIELDS.find((f) => f.path === path)
  if (!field) throw new Error(`unknown brush field ${path}`)
  return field.default
}
