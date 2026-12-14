// SPDX-License-Identifier: Apache-2.0
/**
 * The brush's fields in one table (docs/spec/image-editor.md, Brush options UI › Brush
 * settings, One table): the options bar, the Brush settings panel, the `brush`, `eraser` and
 * `smudge` ops' fields and ranges, the presets' check and the guide's field list are all made
 * from it, so a label and its op field cannot drift. Values are in the op's units (percent,
 * degrees, px); `strokeLook` turns them into the engine's shares where a stroke starts.
 */
import type { Dynamics, Tip, TipShape } from '../paint'
import { TIP_SHAPES } from '../paint'
import type { Key } from '../i18n'
import type { LateKey } from '../late/strings.svelte'
import { PRESSURE_SHAPES, type PressureShape } from './curve'
import type { GrayMap } from './grain'
import { PAPER_IDS, TIP_IDS, isTipId, readyMedia, type PaperId, type TipId } from './ids'

export type BrushTool = 'brush' | 'eraser' | 'smudge'

/**
 * What each tool starts with in the editor, and an op without a preset paints with: Round, the
 * eraser's at hardness 100 (so an eraser after Flying white does not erase in streaks), and
 * Soft round for the smudge (Brush options UI › The preset picker). Here, not in ./presets.ts,
 * so the editor's first open does not carry the preset table.
 */
export const TOOL_START: Record<BrushTool, { preset: string; values: Record<string, unknown> }> = {
  brush: { preset: 'round', values: {} },
  eraser: { preset: 'round', values: { hardness: 100 } },
  smudge: { preset: 'soft-round', values: { size: 40, hardness: 0 } },
}
/** the panel's sections in their order; batch 3 adds `wet` (WET_FIELDS) */
export const SECTIONS = ['tip', 'shape', 'dynamics', 'texture', 'ink'] as const
export type Section = (typeof SECTIONS)[number] | 'wet'

interface Common {
  /** the op's field: a name, or `group.name` inside the op's `tip`, `dynamics`, `texture` or `ink` object */
  path: string
  tools: readonly BrushTool[]
  /** what the guide says beyond the label, range and default */
  description: string
}
type Value =
  | { type: 'number'; min: number; max: number; unit: '%' | 'px' | '°'; default: number }
  | { type: 'enum'; values: readonly string[]; default: string }
  | { type: 'boolean'; default: boolean }
type Control = 'slider' | 'tiles' | 'dial' | 'checkbox' | 'number' | 'shapes'
export type BrushField = Common &
  Value &
  (
    | { section: 'bar'; label: Key; control: 'slider' }
    | { section: Section; label: LateKey; control: Control }
  )

const ALL: readonly BrushTool[] = ['brush', 'eraser', 'smudge']
const PAINT: readonly BrushTool[] = ['brush', 'eraser']

/** a 0–100 % slider of the panel */
const pct = (
  path: string,
  label: LateKey,
  section: Section,
  def: number,
  description: string,
  tools = ALL,
  min = 0,
): BrushField => ({
  path,
  label,
  section,
  control: 'slider',
  tools,
  type: 'number',
  min,
  max: 100,
  unit: '%',
  default: def,
  description,
})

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
    tools: PAINT,
    type: 'number',
    min: 1,
    max: 100,
    unit: '%',
    default: 100,
    description: 'the most the stroke covers, however often it crosses itself',
  },
  {
    path: 'flow',
    label: 'flow',
    section: 'bar',
    control: 'slider',
    tools: PAINT,
    type: 'number',
    min: 1,
    max: 100,
    unit: '%',
    default: 100,
    description: 'how much paint each dab lays; overlapping dabs build up to the opacity',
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
    values: [...TIP_SHAPES, ...TIP_IDS],
    default: 'round',
    description:
      'round (a circle or ellipse), flat (a chisel: a rectangle with rounded corners), bristle (the flat tip in streaks along the stroke), or a bitmap tip: bristle-round (ink brush), bristle-split (flying white), bristle-flat (flat oil), knife, chalk, charcoal, pencil, splash (three blobs, one per dab), wash',
  },
  pct(
    'hardness',
    'hardness',
    'tip',
    70,
    'the share of the radius at full strength; round and flat tips only',
  ),
  pct(
    'tip.roundness',
    'tipRoundness',
    'shape',
    100,
    "the tip's short axis over its long one",
    ALL,
    1,
  ),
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
  {
    path: 'dynamics.sizeCurve',
    label: 'sizeCurve',
    section: 'dynamics',
    control: 'shapes',
    tools: ALL,
    type: 'enum',
    values: PRESSURE_SHAPES,
    default: 'linear',
    description:
      "how a pen's pressure scales the size: off, linear, soft (most at a light touch) or firm (only at a press)",
  },
  pct(
    'dynamics.sizeMin',
    'sizeMin',
    'dynamics',
    20,
    'the size at no pressure, a share of the size',
  ),
  {
    path: 'dynamics.flowCurve',
    label: 'flowCurve',
    section: 'dynamics',
    control: 'shapes',
    tools: PAINT,
    type: 'enum',
    values: PRESSURE_SHAPES,
    default: 'off',
    description: "how a pen's pressure scales the flow: off, linear, soft or firm",
  },
  pct(
    'dynamics.flowMin',
    'flowMin',
    'dynamics',
    0,
    'the flow at no pressure, a share of the flow',
    PAINT,
  ),
  pct(
    'dynamics.scatter',
    'scatter',
    'dynamics',
    0,
    'each dab moves at random inside a disc of this share of its size',
  ),
  pct(
    'dynamics.sizeJitter',
    'sizeJitter',
    'dynamics',
    0,
    "each dab's size shrinks at random by up to this share",
  ),
  {
    path: 'dynamics.angleJitter',
    label: 'angleJitter',
    section: 'dynamics',
    control: 'slider',
    tools: ALL,
    type: 'number',
    min: 0,
    max: 180,
    unit: '°',
    default: 0,
    description: 'each dab turns at random by up to this many degrees either way',
  },
  {
    path: 'texture.paper',
    label: 'paper',
    section: 'texture',
    control: 'tiles',
    tools: PAINT,
    type: 'enum',
    values: PAPER_IDS,
    default: 'smooth',
    description:
      "the picture's paper (saved in PNG and PSD): smooth, xuan, watercolour, pastel or canvas; naming it sets the picture's paper; default the picture's own",
  },
  pct(
    'texture.grain',
    'grain',
    'texture',
    0,
    "how much the paper's tooth shows: its valleys lose this share",
    PAINT,
  ),
  pct('ink.load', 'inkLoad', 'ink', 100, 'the ink the brush starts each stroke with', ['brush'], 1),
  pct(
    'ink.depletion',
    'inkDepletion',
    'ink',
    0,
    'how fast the ink runs out with the way (its weak hairs stop first)',
    ['brush'],
  ),
]

/**
 * Batch 3's wet fields: the presets may name them already (they paint without them until
 * then), and the panel's Wet section and the ops take them once batch 3 lands.
 */
export const WET_FIELDS: readonly BrushField[] = [
  pct('wet.wetness', 'wetness', 'wet', 0, 'how wet the paint is', ['brush']),
  pct('wet.pickup', 'pickup', 'wet', 0, 'how much colour the brush picks up from the picture', [
    'brush',
  ]),
  pct('wet.edgeDarkening', 'edgeDarkening', 'wet', 0, 'how much the paint gathers at its edges', [
    'brush',
  ]),
  pct('wet.granulation', 'granulation', 'wet', 0, 'how much pigment settles in the paper', [
    'brush',
  ]),
]

/** the fields a stroke reads: the person's brush (the picture's paper is not one of them) */
export const STROKE_FIELDS = BRUSH_FIELDS.filter((f) => f.path !== 'texture.paper')

/** a brush's values as an op names them: the bar's fields and the `tip`, `dynamics`, `texture` and `ink` objects */
export interface BrushValues {
  size: number
  opacity: number
  flow: number
  hardness: number
  strength: number
  tip: { shape: TipShape | TipId; roundness: number; angle: number; angleFollowsStroke: boolean }
  dynamics: {
    taperStart: number
    taperEnd: number
    sizeCurve: PressureShape
    sizeMin: number
    flowCurve: PressureShape
    flowMin: number
    scatter: number
    sizeJitter: number
    angleJitter: number
  }
  texture: { grain: number }
  ink: { load: number; depletion: number }
}

/** a field's value in `values` (by its path) */
export function valueAt(values: object, path: string): unknown {
  const dot = path.indexOf('.')
  const v = values as Record<string, unknown>
  if (dot < 0) return v[path]
  return (v[path.slice(0, dot)] as Record<string, unknown> | undefined)?.[path.slice(dot + 1)]
}

// thousands of agent strokes each read every field
let fieldByPath: Map<string, BrushField> | null = null

/** sets a field's value in `values` (by its path), making its group's object when missing */
export function setValueAt(values: object, path: string, value: unknown): void {
  const keys = path.split('.')
  const last = keys.pop()!
  const owner = keys.reduce<Record<string, unknown>>(
    (o, k) => (o[k] ??= {}) as Record<string, unknown>,
    values as Record<string, unknown>,
  )
  owner[last] = value
}

/** the value at `path` of a brush's values (a preset's or an op's), else the field's default */
export function fieldValue(values: object, path: string): number | string | boolean {
  const at = valueAt(values, path)
  if (at !== undefined) return at as number | string | boolean
  fieldByPath ??= new Map([...BRUSH_FIELDS, ...WET_FIELDS].map((f) => [f.path, f]))
  const field = fieldByPath.get(path)
  if (!field) throw new Error(`unknown brush field ${path}`)
  return field.default
}

/** every stroke field at its default, or at `values`' where it names one */
export function brushDefaults(values: object = {}): BrushValues {
  const out = { tip: {}, dynamics: {}, texture: {}, ink: {} } as BrushValues
  for (const f of STROKE_FIELDS) setValueAt(out, f.path, fieldValue(values, f.path))
  return out
}

/** what a stroke takes from a brush's values, in the engine's units (src/paint.ts PaintOptions) */
export interface StrokeLook {
  tip: Partial<Tip>
  dynamics: Partial<Dynamics>
  flow: number
  grain: number
  ink: { load: number; depletion: number }
}

/** an op's or the panel's values (any field may be missing: its default) in the engine's units */
export function strokeLook(values: object): StrokeLook {
  const n = (path: string) => fieldValue(values, path) as number
  const share = (path: string) => n(path) / 100
  return {
    tip: {
      shape: fieldValue(values, 'tip.shape') as Tip['shape'],
      roundness: share('tip.roundness'),
      angle: n('tip.angle'),
      angleFollowsStroke: fieldValue(values, 'tip.angleFollowsStroke') as boolean,
    },
    dynamics: {
      taperStart: n('dynamics.taperStart'),
      taperEnd: n('dynamics.taperEnd'),
      sizeCurve: fieldValue(values, 'dynamics.sizeCurve') as PressureShape,
      sizeMin: share('dynamics.sizeMin'),
      flowCurve: fieldValue(values, 'dynamics.flowCurve') as PressureShape,
      flowMin: share('dynamics.flowMin'),
      scatter: share('dynamics.scatter'),
      sizeJitter: share('dynamics.sizeJitter'),
      angleJitter: n('dynamics.angleJitter'),
    },
    flow: share('flow'),
    grain: share('texture.grain'),
    ink: { load: share('ink.load'), depletion: share('ink.depletion') },
  }
}

/** the bitmap tip a brush's values name, if any */
export function bitmapTip(values: object): TipId | null {
  const shape = fieldValue(values, 'tip.shape')
  return isTipId(shape) ? shape : null
}

/** the tip maps and the paper a stroke of `values` on `paper` takes, where they have loaded (./media.ts) */
export function strokeMedia(
  values: object,
  paper: PaperId,
): { tipMaps: readonly GrayMap[] | null; paper: GrayMap | null } {
  const tip = bitmapTip(values)
  return {
    tipMaps: (tip && readyMedia.get(tip)) || null,
    paper: readyMedia.get(paper)?.[0] ?? null,
  }
}

export type { PaperId }
