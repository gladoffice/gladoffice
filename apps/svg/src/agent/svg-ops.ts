// SPDX-License-Identifier: Apache-2.0
/**
 * The SVG op catalog (docs/spec/svg-editor.md, AI; docs/spec/ai.md, Operation catalogs):
 * shared by the in-app agent (`svg_apply`) and the CLI and MCP server. No DOM, no Svelte,
 * no Node APIs. Every op has a JSON schema, a short note and a guide group, is checked
 * against its schema and is a pure `project → project` step built on the editor's own
 * edits (factories, align, structure, path, track and bone commands). A batch applies
 * whole or not at all; a rejected op names its index, reason and usage.
 */
import {
  didYouMean,
  OpError,
  signatureOf,
  type GuideTopic,
  type JsonSchema,
  type OpCatalogBody,
  type OpFailure,
} from '@gladoffice/platform/op-catalog'
import {
  addBone,
  addIk,
  attachNodes,
  detachNodes,
  flipIkBend,
  removeBone,
  removeIk,
  renameBone,
  reparentBone,
  setBoneSetup,
} from '../bones/edit'
import { isBoneDescendant } from '../bones/pose'
import { arePathDataCompatible } from '../engine/interpolate'
import { parsePathData } from '../engine/path'
import { isConvertibleToPath } from '../engine/to-path'
import { alignNodes, distributeNodes, type AlignMode } from '../model/align'
import {
  createEllipse,
  createGroup,
  createImage,
  createLine,
  createPath,
  createPolygon,
  createRect,
  createText,
} from '../model/factories'
import { findParentId } from '../model/geometry'
import type {
  AnimatableProperty,
  BoneId,
  Easing,
  EasingPresetName,
  KeyframeValue,
  NodeId,
  Paint,
  Project,
  SceneNode,
  Stroke,
  Transform,
  Vec2,
} from '../model/types'
import { SetNodePropsCommand, type NodePropsPatch } from '../store/commands'
import { AddSnapshotCommand, cloneSnapshot, collectSubtrees } from '../store/editor-actions'
import { ConvertToPathCommand } from '../store/path-commands'
import { SetProjectTimingCommand } from '../store/project-commands'
import {
  AddNodeCommand,
  GroupCommand,
  RemoveNodesCommand,
  ReorderCommand,
  UngroupCommand,
} from '../store/structure-commands'
import {
  isTrackOf,
  MoveKeyframesCommand,
  RemoveKeyframesCommand,
  SetKeyframeCommand,
  SetKeyframeEasingCommand,
  type TrackTarget,
} from '../store/track-commands'
import { BOOLEAN_MODES, booleanShapes, loadClipper, type Clipper } from './boolean'
import { SVG_GUIDE_INTRO, svgGuideTopics } from './guide'
import { schemaError } from './schema'

export { describeSvg, type DescribeOptions } from './describe'
export { SVG_GUIDE_INTRO, svgGuideTopics }

// ── value schemas ──────────────────────────────────────────────────────

const num = (description?: string, extra: JsonSchema = {}): JsonSchema => ({
  type: 'number',
  ...(description ? { description } : {}),
  ...extra,
})
const int = (description: string, extra: JsonSchema = {}): JsonSchema => ({
  type: 'integer',
  description,
  ...extra,
})
const bool = (description: string): JsonSchema => ({ type: 'boolean', description })
const text = (description: string, extra: JsonSchema = {}): JsonSchema => ({
  type: 'string',
  description,
  ...extra,
})
const ref = (what: string): JsonSchema => text(`${what} id`, { minLength: 1 })
const refs = (what: string, min = 1): JsonSchema => ({
  type: 'array',
  items: ref(what),
  minItems: min,
  description: `${what} ids`,
})
const newId: JsonSchema = text(
  'the new id (letters, digits, _ - . :); a free one is made when left out',
  { pattern: '^[A-Za-z_][A-Za-z0-9_.:-]{0,63}$' },
)
const color: JsonSchema = text('a colour #rrggbb or #rrggbbaa', {
  pattern: '^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$',
})
const unit = (description: string): JsonSchema => num(description, { minimum: 0, maximum: 1 })
const point: JsonSchema = {
  type: 'object',
  properties: { x: num(), y: num() },
  required: ['x', 'y'],
  additionalProperties: false,
}
const gradient: JsonSchema = {
  type: 'object',
  description: "a linear gradient {from, to, stops} in the shape's own coordinates",
  properties: {
    from: point,
    to: point,
    stops: {
      type: 'array',
      minItems: 2,
      items: {
        type: 'object',
        properties: { offset: unit('0 to 1'), color, opacity: unit('0 to 1, default 1') },
        required: ['offset', 'color'],
        additionalProperties: false,
      },
    },
  },
  required: ['from', 'to', 'stops'],
  additionalProperties: false,
}
const paint: JsonSchema = {
  anyOf: [{ enum: ['none'] }, color, gradient],
  description: '"none", a colour #rrggbb(aa) or a linear gradient {from, to, stops}',
}
const strokeFields: JsonSchema = {
  type: 'object',
  description: 'the stroke fields to change; a new stroke starts black, 1 px',
  properties: {
    paint: { anyOf: [color, gradient], description: 'a colour or a linear gradient' },
    width: num('px', { minimum: 0 }),
    cap: { enum: ['butt', 'round', 'square'] },
    join: { enum: ['miter', 'round', 'bevel'] },
    dash: { type: 'array', items: num(undefined, { minimum: 0 }), description: 'dash lengths' },
    dashOffset: num('px'),
  },
  additionalProperties: false,
}
const stroke: JsonSchema = {
  anyOf: [{ enum: ['none'] }, strokeFields],
  description: '"none" or {paint, width, cap, join, dash, dashOffset} (fields to change)',
}
const EASING_PRESETS: EasingPresetName[] = [
  'easeInQuad',
  'easeOutQuad',
  'easeInOutQuad',
  'easeInCubic',
  'easeOutCubic',
  'easeInOutCubic',
  'easeInBack',
  'easeOutBack',
  'easeInOutBack',
  'easeOutBounce',
  'easeOutElastic',
]
const easing: JsonSchema = {
  anyOf: [
    { enum: ['linear', 'hold', ...EASING_PRESETS] },
    {
      type: 'array',
      items: num(),
      minItems: 4,
      maxItems: 4,
      description: 'a cubic bezier [x1, y1, x2, y2]',
    },
  ],
  description:
    'how the value moves on to the next key: linear (default), hold, a preset name or a cubic bezier [x1, y1, x2, y2]',
}
const PROPERTIES: AnimatableProperty[] = [
  'x',
  'y',
  'rotation',
  'scaleX',
  'scaleY',
  'opacity',
  'fillColor',
  'strokeColor',
  'strokeWidth',
  'pathD',
  'dashOffset',
]
const BONE_PROPERTIES: AnimatableProperty[] = ['x', 'y', 'rotation']
const property: JsonSchema = {
  enum: PROPERTIES,
  description: 'a bone takes x, y and rotation only',
}
const target: Record<string, JsonSchema> = {
  node: ref('the animated layer (or give bone)'),
  bone: ref('the animated bone (or give node)'),
}
const time: JsonSchema = num('ms from the start', { minimum: 0 })

/** Fields every add op takes besides its geometry. */
const placement: Record<string, JsonSchema> = {
  id: newId,
  name: text('the layer name people see'),
  parent: ref('a group to add it to (default: the top level)'),
  index: int('its place among the parent’s layers from the back (0 = bottom); default on top', {
    minimum: 0,
  }),
  fill: paint,
  stroke,
  opacity: unit('0 to 1'),
  rotation: num('degrees, clockwise, about the shape’s anchor'),
  scaleX: num(),
  scaleY: num(),
}

// ── the catalog ────────────────────────────────────────────────────────

export type SvgOpGroup = 'shapes' | 'style' | 'arrange' | 'path' | 'animate' | 'bones' | 'document'

interface OpDef {
  group: SvgOpGroup
  note: string
  fields: Record<string, JsonSchema>
  required?: string[]
  examples?: string[]
}

const OPS = {
  // shapes
  addRect: {
    group: 'shapes',
    note: 'Add a rectangle; x, y is its top-left corner',
    fields: {
      ...placement,
      x: num(),
      y: num(),
      width: num(undefined, { minimum: 0 }),
      height: num(undefined, { minimum: 0 }),
      rx: num('corner radius', { minimum: 0 }),
    },
    required: ['x', 'y', 'width', 'height'],
    examples: ['{"op":"addRect","id":"sky","x":0,"y":0,"width":800,"height":600,"fill":"#bfe3ff"}'],
  },
  addEllipse: {
    group: 'shapes',
    note: 'Add an ellipse or circle around its centre cx, cy',
    fields: {
      ...placement,
      cx: num(),
      cy: num(),
      rx: num(undefined, { minimum: 0 }),
      ry: num(undefined, { minimum: 0 }),
    },
    required: ['cx', 'cy', 'rx', 'ry'],
  },
  addLine: {
    group: 'shapes',
    note: 'Add a line from x1, y1 to x2, y2 (stroked, no fill)',
    fields: { ...placement, x1: num(), y1: num(), x2: num(), y2: num() },
    required: ['x1', 'y1', 'x2', 'y2'],
  },
  addPolygon: {
    group: 'shapes',
    note: 'Add a polygon (or an open polyline) through points',
    fields: {
      ...placement,
      points: { type: 'array', items: point, minItems: 2 },
      closed: bool('default true; false makes a polyline'),
    },
    required: ['points'],
  },
  addPath: {
    group: 'shapes',
    note: 'Add a path from SVG path data d, placed at x, y',
    fields: { ...placement, d: text('SVG path data', { minLength: 1 }), x: num(), y: num() },
    required: ['d'],
    examples: [
      '{"op":"addPath","d":"M0 0 C40 -60 120 -60 160 0","x":100,"y":300,"fill":"none","stroke":{"paint":"#222222","width":4}}',
    ],
  },
  addText: {
    group: 'shapes',
    note: 'Add a line of text; x, y is the start of its baseline',
    fields: {
      ...placement,
      text: text('the text'),
      x: num(),
      y: num(),
      fontSize: num('px', { minimum: 1 }),
      fontFamily: text('a CSS font family'),
      fontWeight: int('100 to 900', { minimum: 1, maximum: 1000 }),
      align: { enum: ['start', 'middle', 'end'], description: 'where x is on the line' },
    },
    required: ['text', 'x', 'y'],
  },
  addImage: {
    group: 'shapes',
    note: 'Add an image from a data URL; x, y is its top-left corner',
    fields: {
      ...placement,
      href: text('a data:image/png, jpeg, gif, webp or svg+xml URL', {
        pattern: '^data:image/(png|jpeg|gif|webp|svg\\+xml)[;,]',
      }),
      x: num(),
      y: num(),
      width: num(undefined, { minimum: 0 }),
      height: num(undefined, { minimum: 0 }),
    },
    required: ['href', 'x', 'y', 'width', 'height'],
  },
  addGroup: {
    group: 'shapes',
    note: 'Add an empty group at x, y (fill it with moveInto)',
    fields: { ...placement, x: num(), y: num() },
  },
  update: {
    group: 'shapes',
    note: 'Change a layer’s geometry or text (the fields of its type)',
    fields: {
      id: ref('layer'),
      width: num('rectangle, image', { minimum: 0 }),
      height: num('rectangle, image', { minimum: 0 }),
      rx: num('rectangle corner radius, ellipse', { minimum: 0 }),
      ry: num('ellipse', { minimum: 0 }),
      x1: num('line start'),
      y1: num('line start'),
      x2: num('line end'),
      y2: num('line end'),
      points: { type: 'array', items: point, minItems: 2, description: 'polygon' },
      closed: bool('polygon'),
      text: text('text'),
      fontSize: num('text', { minimum: 1 }),
      fontFamily: text('text'),
      fontWeight: int('text', { minimum: 1, maximum: 1000 }),
      align: { enum: ['start', 'middle', 'end'], description: 'text' },
      href: text('image: a data:image URL', {
        pattern: '^data:image/(png|jpeg|gif|webp|svg\\+xml)[;,]',
      }),
    },
    required: ['id'],
  },
  remove: {
    group: 'shapes',
    note: 'Delete layers (a group with its contents) and their tracks',
    fields: { ids: refs('layer') },
    required: ['ids'],
  },
  duplicate: {
    group: 'shapes',
    note: 'Copy a layer (a group with its contents) above itself, moved by dx, dy',
    fields: { id: ref('layer'), newId, dx: num('default 10'), dy: num('default 10') },
    required: ['id'],
  },
  rename: {
    group: 'shapes',
    note: 'Rename a layer',
    fields: { id: ref('layer'), name: text('the new name') },
    required: ['id', 'name'],
  },
  setHidden: {
    group: 'shapes',
    note: 'Hide or show layers',
    fields: { ids: refs('layer'), hidden: bool('true hides') },
    required: ['ids', 'hidden'],
  },
  setLocked: {
    group: 'shapes',
    note: 'Lock or unlock layers on the canvas',
    fields: { ids: refs('layer'), locked: bool('true locks') },
    required: ['ids', 'locked'],
  },
  reorder: {
    group: 'shapes',
    note: 'Move a layer within its parent: to front, back, forward, backward or an index',
    fields: {
      id: ref('layer'),
      to: { enum: ['front', 'back', 'forward', 'backward'] },
      index: int('place from the back (0 = bottom)', { minimum: 0 }),
    },
    required: ['id'],
  },
  group: {
    group: 'shapes',
    note: 'Wrap layers in a new group, keeping how they look',
    fields: { ids: refs('layer'), id: newId, name: text('the group name') },
    required: ['ids'],
  },
  ungroup: {
    group: 'shapes',
    note: 'Dissolve a group; its layers keep how they look',
    fields: { id: ref('group') },
    required: ['id'],
  },
  moveInto: {
    group: 'shapes',
    note: 'Move layers into a group (or to the top level with null), keeping how they look',
    fields: {
      ids: refs('layer'),
      parent: {
        anyOf: [ref('group'), { type: 'null' }],
        description: 'a group id, or null for the top level',
      },
      index: int('place from the back (0 = bottom); default on top', { minimum: 0 }),
    },
    required: ['ids', 'parent'],
  },
  // style
  setStyle: {
    group: 'style',
    note: 'Set fill, stroke and opacity of layers',
    fields: { ids: refs('layer'), fill: paint, stroke, opacity: unit('0 to 1') },
    required: ['ids'],
    examples: [
      '{"op":"setStyle","ids":["sun"],"fill":"#ffcc00","stroke":{"paint":"#aa6600","width":3}}',
    ],
  },
  // arrange
  transform: {
    group: 'arrange',
    note: 'Set position (x, y or by dx, dy), rotation and scale of layers',
    fields: {
      ids: refs('layer'),
      x: num(),
      y: num(),
      dx: num('move by'),
      dy: num('move by'),
      rotation: num('degrees, clockwise'),
      scaleX: num(),
      scaleY: num(),
    },
    required: ['ids'],
  },
  align: {
    group: 'arrange',
    note: 'Align two or more layers to their common box',
    fields: {
      ids: refs('layer', 2),
      to: { enum: ['left', 'centerX', 'right', 'top', 'centerY', 'bottom'] },
    },
    required: ['ids', 'to'],
  },
  distribute: {
    group: 'arrange',
    note: 'Space three or more layers evenly by their centres',
    fields: { ids: refs('layer', 3), axis: { enum: ['horizontal', 'vertical'] } },
    required: ['ids', 'axis'],
  },
  // path
  setPath: {
    group: 'path',
    note: 'Replace the path data of a path',
    fields: { id: ref('path'), d: text('SVG path data', { minLength: 1 }) },
    required: ['id', 'd'],
  },
  toPath: {
    group: 'path',
    note: 'Turn rectangles, ellipses, lines and polygons into paths',
    fields: { ids: refs('layer') },
    required: ['ids'],
  },
  boolean: {
    group: 'path',
    note: 'Combine two or more shapes into one path (union, subtract, intersect, exclude)',
    fields: {
      ids: refs('shape', 2),
      mode: {
        enum: [...BOOLEAN_MODES],
        description: 'subtract takes the later shapes from the first',
      },
      id: newId,
      name: text('the path name (default: the first shape’s)'),
    },
    required: ['ids', 'mode'],
    examples: ['{"op":"boolean","ids":["a","b"],"mode":"union","id":"blob"}'],
  },
  // animate
  setTiming: {
    group: 'animate',
    note: 'Set the animation’s duration (ms), frame rate and loop',
    fields: {
      duration: num('ms', { minimum: 1 }),
      fps: int('frames per second', { minimum: 1, maximum: 240 }),
      loop: bool('default true; false plays once and holds the end (a reveal)'),
    },
  },
  setKeys: {
    group: 'animate',
    note: 'Set keyframes of a layer’s or a bone’s property (adds the track)',
    fields: {
      ...target,
      property,
      keys: {
        type: 'array',
        minItems: 1,
        items: {
          type: 'object',
          properties: {
            time,
            value: {
              anyOf: [{ type: 'number' }, { type: 'string' }],
              description:
                'a number; a colour #rrggbb(aa) for fillColor and strokeColor; path data for pathD',
            },
            easing,
          },
          required: ['time', 'value'],
          additionalProperties: false,
        },
      },
    },
    required: ['property', 'keys'],
    examples: [
      '{"op":"setKeys","node":"ball","property":"y","keys":[{"time":0,"value":100,"easing":"easeInQuad"},{"time":500,"value":400}]}',
    ],
  },
  moveKey: {
    group: 'animate',
    note: 'Move one keyframe to another time',
    fields: { ...target, property, time, to: time },
    required: ['property', 'time', 'to'],
  },
  removeKeys: {
    group: 'animate',
    note: 'Remove keyframes at the given times',
    fields: { ...target, property, times: { type: 'array', items: time, minItems: 1 } },
    required: ['property', 'times'],
  },
  removeTrack: {
    group: 'animate',
    note: 'Remove a whole track (every key of one property)',
    fields: { ...target, property },
    required: ['property'],
  },
  // bones
  addBone: {
    group: 'bones',
    note: 'Add a bone from its pivot to its tip (artboard px); no tip: a zero-length bone',
    fields: {
      id: newId,
      name: text('the bone name'),
      parent: ref('the parent bone (default: a root bone)'),
      from: { ...point, description: 'the pivot, artboard px' },
      to: { ...point, description: 'the tip, artboard px' },
    },
    required: ['from'],
    examples: [
      '{"op":"addBone","id":"thigh","parent":"hip","from":{"x":400,"y":300},"to":{"x":400,"y":380}}',
    ],
  },
  setBone: {
    group: 'bones',
    note: 'Change a bone’s name or setup pose (x, y in its parent’s space)',
    fields: {
      id: ref('bone'),
      name: text('the bone name'),
      x: num(),
      y: num(),
      rotation: num('degrees, clockwise, relative to the parent bone'),
      length: num(undefined, { minimum: 0 }),
      carry: bool(
        'default true: attached parts and child bones follow; false moves the bone alone',
      ),
    },
    required: ['id'],
  },
  removeBone: {
    group: 'bones',
    note: 'Delete a bone: children move up, parts are detached, its tracks and IK go',
    fields: { id: ref('bone') },
    required: ['id'],
  },
  reparentBone: {
    group: 'bones',
    note: 'Move a bone under another (or to the root with null), keeping its place',
    fields: {
      id: ref('bone'),
      parent: { anyOf: [ref('bone'), { type: 'null' }], description: 'a bone id or null' },
    },
    required: ['id', 'parent'],
  },
  attach: {
    group: 'bones',
    note: 'Attach layers to a bone; they move rigidly with it',
    fields: { ids: refs('layer'), bone: ref('bone') },
    required: ['ids', 'bone'],
  },
  detach: {
    group: 'bones',
    note: 'Detach layers from their bones',
    fields: { ids: refs('layer') },
    required: ['ids'],
  },
  addIk: {
    group: 'bones',
    note: 'Add IK to a bone and its parent (a limb), with a new target bone at its tip',
    fields: {
      bone: ref('the chain’s last bone'),
      id: newId,
      target: { ...newId, description: 'the new target bone’s id (made when left out)' },
      oneBone: bool('true: the bone alone aims at the target'),
    },
    required: ['bone'],
  },
  removeIk: {
    group: 'bones',
    note: 'Remove an IK constraint; its target bone stays',
    fields: { id: ref('IK constraint') },
    required: ['id'],
  },
  flipBend: {
    group: 'bones',
    note: 'Flip which way a two-bone IK limb bends',
    fields: { id: ref('IK constraint') },
    required: ['id'],
  },
  // document
  setArtboard: {
    group: 'document',
    note: 'Set the artboard size and background colour',
    fields: {
      width: num('px', { minimum: 1 }),
      height: num('px', { minimum: 1 }),
      background: color,
    },
  },
} satisfies Record<string, OpDef>

export type SvgOpName = keyof typeof OPS
export const SVG_OP_NAMES = Object.keys(OPS) as SvgOpName[]

const GROUPS: { name: SvgOpGroup; summary: string }[] = [
  { name: 'shapes', summary: 'add, change, remove, order and group layers' },
  { name: 'style', summary: 'fill, stroke, opacity' },
  { name: 'arrange', summary: 'position, rotation, scale, align, distribute' },
  { name: 'path', summary: 'path data, convert to path, boolean' },
  { name: 'animate', summary: 'duration, fps, keyframes and easing' },
  { name: 'bones', summary: 'bones, attached parts, IK' },
  { name: 'document', summary: 'artboard size and background' },
]

function opSchema(name: SvgOpName): JsonSchema {
  const def: OpDef = OPS[name]
  const required = new Set(def.required ?? [])
  // required fields first, so a signature reads {x, y, width, height, id?, …}
  const fields = Object.entries(def.fields).sort(
    ([a], [b]) => Number(required.has(b)) - Number(required.has(a)),
  )
  return {
    type: 'object',
    description: def.note,
    properties: { op: { const: name }, ...Object.fromEntries(fields) },
    required: ['op', ...(def.required ?? [])],
    additionalProperties: false,
  }
}

let cached: OpCatalogBody | undefined
/** The catalog without the CLI's fingerprint: one entry per op with its JSON schema. */
export function svgOpCatalogBody(): OpCatalogBody {
  cached ??= {
    domain: 'svg',
    groups: GROUPS.map((group) => ({
      ...group,
      ops: SVG_OP_NAMES.filter((name) => OPS[name].group === group.name),
    })),
    ops: SVG_OP_NAMES.map((name) => {
      const def: OpDef = OPS[name]
      const schema = opSchema(name)
      return {
        op: name,
        group: def.group,
        signature: signatureOf(schema),
        note: def.note,
        schema,
        ...(def.examples ? { examples: def.examples } : {}),
      }
    }),
  }
  return cached
}

/** One guide topic per op group: its ops with their fields, and how to use them. */
export function svgGuide(): GuideTopic[] {
  return svgGuideTopics(svgOpCatalogBody())
}

// ── running a batch ────────────────────────────────────────────────────

/** What one op made, for the result: the ids it created. */
export interface SvgOpRecord {
  op: string
  created?: string[]
}

export type SvgOpsResult = { project: Project; records: SvgOpRecord[] } | { failure: OpFailure }

interface Context {
  clip?: Clipper
  created: string[]
}

type Op = { op: SvgOpName } & Record<string, unknown>

function parseOp(raw: unknown): Op {
  const name = (raw as { op?: unknown } | null)?.op
  if (typeof name !== 'string' || !(name in OPS)) {
    const guess = typeof name === 'string' ? didYouMean(name, SVG_OP_NAMES) : undefined
    throw new OpError(
      `unknown op "${String(name)}". Supported ops: [${SVG_OP_NAMES.join(', ')}]`,
      'unknown_op',
      { supported: [...SVG_OP_NAMES], ...(guess ? { did_you_mean: guess } : {}) },
    )
  }
  const error = schemaError(opSchema(name as SvgOpName), raw)
  if (error) {
    const guess = /did you mean "([^"]+)"/.exec(error)?.[1]
    throw new OpError(`${name}: ${error}`, 'op_rejected', {
      usage: usage(name as SvgOpName),
      ...(guess ? { did_you_mean: guess } : {}),
    })
  }
  return raw as Op
}

function usage(name: SvgOpName): string {
  return `Usage: ${name} ${signatureOf(opSchema(name))} (fields: guide ${OPS[name].group})`
}

/** The ops that need `polygon-clipping`, which loads only when a batch has one. */
const needsClipper = (ops: unknown[]) =>
  ops.some((raw) => (raw as { op?: unknown } | null)?.op === 'boolean')

/**
 * Applies a batch to a copy of `project`: all of it, or nothing and the first failure.
 * Async only because a boolean op loads its clipper on first use.
 */
export async function applySvgOps(project: Project, ops: unknown[]): Promise<SvgOpsResult> {
  let clip: Clipper | undefined
  if (needsClipper(ops)) clip = await loadClipper()
  return applySvgOpsWith(project, ops, clip)
}

/** The same, synchronous, with the clipper already loaded (or no boolean op in the batch). */
export function applySvgOpsWith(project: Project, ops: unknown[], clip?: Clipper): SvgOpsResult {
  let next = project
  const records: SvgOpRecord[] = []
  for (let index = 0; index < ops.length; index++) {
    const name = String((ops[index] as { op?: unknown } | null)?.op ?? '?')
    try {
      const op = parseOp(ops[index])
      const context: Context = { ...(clip ? { clip } : {}), created: [] }
      next = APPLY[op.op](next, op as never, context)
      records.push({ op: op.op, ...(context.created.length ? { created: context.created } : {}) })
    } catch (error) {
      if (!(error instanceof OpError)) throw error
      return {
        failure: { index, op: name, error: error.message, reason: error.reason, ...error.extra },
      }
    }
  }
  return { project: next, records }
}

// ── finding things ─────────────────────────────────────────────────────

function nodeOf(project: Project, id: string): SceneNode {
  const node = project.nodes[id]
  if (node) return node
  const guess = didYouMean(id, Object.keys(project.nodes))
  throw new OpError(`no layer "${id}"`, 'target_not_found', {
    ...(guess ? { did_you_mean: guess } : {}),
  })
}
const nodesOf = (project: Project, ids: string[]) => ids.map((id) => nodeOf(project, id))

function boneOf(project: Project, id: string) {
  const bone = project.bones?.[id]
  if (bone) return bone
  const guess = didYouMean(id, Object.keys(project.bones ?? {}))
  throw new OpError(`no bone "${id}"`, 'target_not_found', {
    ...(guess ? { did_you_mean: guess } : {}),
  })
}

function ikOf(project: Project, id: string) {
  const ik = (project.ik ?? []).find((constraint) => constraint.id === id)
  if (ik) return ik
  const guess = didYouMean(
    id,
    (project.ik ?? []).map((constraint) => constraint.id),
  )
  throw new OpError(`no IK constraint "${id}"`, 'target_not_found', {
    ...(guess ? { did_you_mean: guess } : {}),
  })
}

function groupOf(project: Project, id: string) {
  const node = nodeOf(project, id)
  if (node.type !== 'group') throw new OpError(`"${id}" is a ${node.type}, not a group`)
  return node
}

const usedIds = (project: Project) =>
  new Set([
    ...Object.keys(project.nodes),
    ...Object.keys(project.bones ?? {}),
    ...(project.ik ?? []).map((constraint) => constraint.id),
  ])

/** The id asked for (refused when taken), or the first free `<prefix><n>`. */
function freshId(project: Project, wanted: unknown, prefix: string, taken = usedIds(project)) {
  if (typeof wanted === 'string') {
    if (taken.has(wanted)) throw new OpError(`the id "${wanted}" is already used`)
    return wanted
  }
  let n = 1
  while (taken.has(`${prefix}${n}`)) n++
  return `${prefix}${n}`
}

// ── values ─────────────────────────────────────────────────────────────

interface GradientInput {
  from: Vec2
  to: Vec2
  stops: { offset: number; color: string; opacity?: number }[]
}

function paintOf(value: unknown): Paint {
  if (value === 'none') return { kind: 'none' }
  if (typeof value === 'string') return { kind: 'solid', color: value.toLowerCase() }
  const g = value as GradientInput
  return {
    kind: 'linear-gradient',
    from: { x: g.from.x, y: g.from.y },
    to: { x: g.to.x, y: g.to.y },
    stops: [...g.stops]
      .sort((a, b) => a.offset - b.offset)
      .map((stop) => ({
        offset: stop.offset,
        color: stop.color.toLowerCase(),
        opacity: stop.opacity ?? 1,
      })),
  }
}

const NEW_STROKE: Stroke = {
  paint: { kind: 'solid', color: '#000000' },
  width: 1,
  cap: 'butt',
  join: 'miter',
  dash: [],
  dashOffset: 0,
}

function strokeOf(value: unknown, current: Stroke | null): Stroke | null {
  if (value === 'none') return null
  const input = value as Partial<Omit<Stroke, 'paint'>> & { paint?: unknown }
  const base = current ?? NEW_STROKE
  return {
    ...base,
    ...(input.paint !== undefined ? { paint: paintOf(input.paint) } : {}),
    ...(input.width !== undefined ? { width: input.width } : {}),
    ...(input.cap !== undefined ? { cap: input.cap } : {}),
    ...(input.join !== undefined ? { join: input.join } : {}),
    ...(input.dash !== undefined ? { dash: [...input.dash] } : {}),
    ...(input.dashOffset !== undefined ? { dashOffset: input.dashOffset } : {}),
  }
}

function easingOf(value: unknown): Easing {
  if (Array.isArray(value)) {
    const [x1, y1, x2, y2] = value as number[]
    if (x1! < 0 || x1! > 1 || x2! < 0 || x2! > 1)
      throw new OpError('a cubic bezier easing needs x1 and x2 between 0 and 1')
    return { kind: 'bezier', p1: { x: x1!, y: y1! }, p2: { x: x2!, y: y2! } }
  }
  if (value === undefined || value === 'linear') return { kind: 'linear' }
  if (value === 'hold') return { kind: 'hold' }
  return { kind: 'preset', name: value as EasingPresetName }
}

function checkPathData(d: string): void {
  if (!parsePathData(d)) throw new OpError('d is not SVG path data the editor can read')
}

/** Only the keys whose value is set (the factories read a present `undefined` as a value). */
function defined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, field]) => field !== undefined),
  ) as Partial<T>
}

type Fields = Record<string, unknown>
const n = (op: Fields, key: string) => op[key] as number | undefined
const s = (op: Fields, key: string) => op[key] as string | undefined
const ids = (op: Fields) => op.ids as string[]

/** The style and transform fields every add op shares, for a factory. */
function common(op: Fields, transform: Partial<Transform>) {
  return defined({
    name: s(op, 'name'),
    opacity: n(op, 'opacity'),
    ...(op.fill !== undefined ? { fill: paintOf(op.fill) } : {}),
    ...(op.stroke !== undefined ? { stroke: strokeOf(op.stroke, null) } : {}),
    transform: defined({
      ...transform,
      rotation: n(op, 'rotation'),
      scaleX: n(op, 'scaleX'),
      scaleY: n(op, 'scaleY'),
    }),
  })
}

function addNode(
  project: Project,
  op: Fields,
  context: Context,
  make: (id: string) => SceneNode,
): Project {
  const parent = s(op, 'parent')
  if (parent !== undefined) groupOf(project, parent)
  const id = freshId(project, op.id, make('').type)
  const node = make(id)
  context.created.push(id)
  return AddNodeCommand(node, parent ?? null, n(op, 'index') ?? Number.POSITIVE_INFINITY).apply(
    project,
  )
}

/** Points in the parent's space as a polygon's local points, placed at their box. */
function placePoints(points: Vec2[]) {
  const minX = Math.min(...points.map((p) => p.x))
  const minY = Math.min(...points.map((p) => p.y))
  const maxX = Math.max(...points.map((p) => p.x))
  const maxY = Math.max(...points.map((p) => p.y))
  return {
    transform: { x: minX, y: minY, anchorX: (maxX - minX) / 2, anchorY: (maxY - minY) / 2 },
    points: points.map((p) => ({ x: p.x - minX, y: p.y - minY })),
  }
}

const unchanged = (before: Project, after: Project, why: string): Project => {
  if (after === before) throw new OpError(why)
  return after
}

/** Fields of `update` that each layer type takes. */
const UPDATE_FIELDS: Record<SceneNode['type'], string[]> = {
  rect: ['width', 'height', 'rx'],
  image: ['width', 'height', 'href'],
  ellipse: ['rx', 'ry'],
  line: ['x1', 'y1', 'x2', 'y2'],
  polygon: ['points', 'closed'],
  text: ['text', 'fontSize', 'fontFamily', 'fontWeight', 'align'],
  path: [],
  group: [],
  foreign: [],
}

function keyTarget(project: Project, op: Fields): TrackTarget {
  const node = s(op, 'node')
  const bone = s(op, 'bone')
  if ((node === undefined) === (bone === undefined))
    throw new OpError('give either node or bone (one of them)')
  if (bone !== undefined) {
    boneOf(project, bone)
    if (!BONE_PROPERTIES.includes(op.property as AnimatableProperty))
      throw new OpError(`a bone animates x, y and rotation only, not ${String(op.property)}`)
    return { boneId: bone }
  }
  nodeOf(project, node!)
  return node!
}

function keyValue(
  project: Project,
  target: TrackTarget,
  property: AnimatableProperty,
  value: unknown,
): KeyframeValue {
  if (property === 'fillColor' || property === 'strokeColor') {
    if (typeof value !== 'string' || !/^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value))
      throw new OpError(`${property} keys take a colour #rrggbb or #rrggbbaa`)
    const node = project.nodes[target as string]!
    const solid =
      property === 'fillColor' ? node.fill.kind === 'solid' : node.stroke?.paint.kind === 'solid'
    if (!solid)
      throw new OpError(
        `${property} animates a solid ${property === 'fillColor' ? 'fill' : 'stroke'}; "${node.id}" has none (set one with setStyle first)`,
      )
    return value.toLowerCase()
  }
  if (property === 'pathD') {
    const node = project.nodes[target as string]!
    if (node.type !== 'path')
      throw new OpError(`pathD animates a path; "${node.id}" is a ${node.type}`)
    if (typeof value !== 'string') throw new OpError('pathD keys take path data')
    checkPathData(value)
    if (!arePathDataCompatible([node.d, value]))
      throw new OpError(
        `a pathD key needs the same commands as the path's own d ("${node.d.slice(0, 40)}"), so the shapes can morph`,
      )
    return value
  }
  if (typeof value !== 'number') throw new OpError(`${property} keys take a number`)
  if (property === 'opacity' && (value < 0 || value > 1))
    throw new OpError('opacity keys are between 0 and 1')
  if (property === 'strokeWidth' && value < 0) throw new OpError('strokeWidth keys are 0 or more')
  return value
}

const trackOf = (project: Project, target: TrackTarget, property: AnimatableProperty) =>
  project.tracks.find((track) => isTrackOf(track, target, property))

function keyAt(project: Project, target: TrackTarget, property: AnimatableProperty, at: number) {
  const track = trackOf(project, target, property)
  const key = track?.keyframes.find((keyframe) => keyframe.time === at)
  if (key) return key
  const times = track?.keyframes.map((keyframe) => keyframe.time) ?? []
  throw new OpError(
    times.length
      ? `no ${property} key at ${at} ms (keys at ${times.join(', ')} ms)`
      : `no ${property} track on this ${typeof target === 'string' ? 'layer' : 'bone'}`,
    'target_not_found',
  )
}

// ── the ops ────────────────────────────────────────────────────────────

type Apply = (project: Project, op: Fields, context: Context) => Project

const APPLY: Record<SvgOpName, Apply> = {
  addRect: (project, op, context) =>
    addNode(project, op, context, (id) =>
      createRect({
        id,
        ...common(op, { x: n(op, 'x'), y: n(op, 'y') }),
        width: n(op, 'width')!,
        height: n(op, 'height')!,
        ...defined({ rx: n(op, 'rx') }),
      } as Parameters<typeof createRect>[0]),
    ),
  addEllipse: (project, op, context) =>
    addNode(project, op, context, (id) =>
      createEllipse({
        id,
        ...common(op, { x: n(op, 'cx'), y: n(op, 'cy') }),
        rx: n(op, 'rx')!,
        ry: n(op, 'ry')!,
      } as Parameters<typeof createEllipse>[0]),
    ),
  addLine: (project, op, context) =>
    addNode(project, op, context, (id) =>
      createLine({
        id,
        ...common(op, { x: n(op, 'x1'), y: n(op, 'y1') }),
        x2: n(op, 'x2')! - n(op, 'x1')!,
        y2: n(op, 'y2')! - n(op, 'y1')!,
      } as Parameters<typeof createLine>[0]),
    ),
  addPolygon: (project, op, context) => {
    const placed = placePoints(op.points as Vec2[])
    const shared = common(op, placed.transform)
    return addNode(project, op, context, (id) =>
      createPolygon({
        id,
        ...shared,
        points: placed.points,
        closed: (op.closed as boolean | undefined) ?? true,
      } as Parameters<typeof createPolygon>[0]),
    )
  },
  addPath: (project, op, context) => {
    checkPathData(s(op, 'd')!)
    return addNode(project, op, context, (id) =>
      createPath({
        id,
        ...common(op, { x: n(op, 'x') ?? 0, y: n(op, 'y') ?? 0 }),
        d: s(op, 'd')!,
      } as Parameters<typeof createPath>[0]),
    )
  },
  addText: (project, op, context) =>
    addNode(project, op, context, (id) =>
      createText({
        id,
        ...common(op, { x: n(op, 'x'), y: n(op, 'y') }),
        text: s(op, 'text')!,
        ...defined({
          fontSize: n(op, 'fontSize'),
          fontFamily: s(op, 'fontFamily'),
          fontWeight: n(op, 'fontWeight'),
          textAnchor: op.align as 'start' | 'middle' | 'end' | undefined,
        }),
      } as Parameters<typeof createText>[0]),
    ),
  addImage: (project, op, context) =>
    addNode(project, op, context, (id) =>
      createImage({
        id,
        ...common(op, { x: n(op, 'x'), y: n(op, 'y') }),
        href: s(op, 'href')!,
        width: n(op, 'width')!,
        height: n(op, 'height')!,
      } as Parameters<typeof createImage>[0]),
    ),
  addGroup: (project, op, context) =>
    addNode(project, op, context, (id) =>
      createGroup({
        id,
        ...common(op, { x: n(op, 'x') ?? 0, y: n(op, 'y') ?? 0 }),
      } as Parameters<typeof createGroup>[0]),
    ),
  update(project, op) {
    const node = nodeOf(project, s(op, 'id')!)
    const allowed = UPDATE_FIELDS[node.type]
    const given = Object.keys(op).filter((key) => key !== 'op' && key !== 'id')
    if (!given.length) throw new OpError('give a field to change')
    const wrong = given.filter((key) => !allowed.includes(key))
    if (wrong.length)
      throw new OpError(
        `${wrong.join(', ')} ${wrong.length === 1 ? 'does' : 'do'} not apply to a ${node.type}${
          allowed.length
            ? ` (its fields: ${allowed.join(', ')})`
            : node.type === 'path'
              ? ' (use setPath)'
              : ''
        }`,
      )
    const patch: NodePropsPatch = defined({
      width: n(op, 'width'),
      height: n(op, 'height'),
      rx: n(op, 'rx'),
      ry: n(op, 'ry'),
      text: s(op, 'text'),
      fontSize: n(op, 'fontSize'),
      fontFamily: s(op, 'fontFamily'),
      fontWeight: n(op, 'fontWeight'),
      textAnchor: op.align as 'start' | 'middle' | 'end' | undefined,
      href: s(op, 'href'),
      closed: op.closed as boolean | undefined,
    })
    if (node.type === 'line') {
      const x = n(op, 'x1') ?? node.transform.x
      const y = n(op, 'y1') ?? node.transform.y
      patch.transform = { x, y }
      patch.x2 = (n(op, 'x2') ?? node.transform.x + node.x2) - x
      patch.y2 = (n(op, 'y2') ?? node.transform.y + node.y2) - y
    }
    if (node.type === 'polygon' && op.points) {
      // the points are in the parent's space: keep the layer where it is, move its points
      patch.points = (op.points as Vec2[]).map((p) => ({
        x: p.x - node.transform.x,
        y: p.y - node.transform.y,
      }))
    }
    return SetNodePropsCommand([node.id], patch).apply(project)
  },
  remove(project, op) {
    nodesOf(project, ids(op))
    return RemoveNodesCommand(ids(op)).apply(project)
  },
  duplicate(project, op, context) {
    const node = nodeOf(project, s(op, 'id')!)
    const id = freshId(project, op.newId, node.type)
    const parentId = findParentId(project, node.id)
    const cloned = cloneSnapshot(
      {
        roots: [node.id],
        nodes: collectSubtrees(project, [node.id]),
        parents: { [node.id]: parentId },
      },
      0,
    )
    const oldRoot = cloned.roots[0]!
    const root = cloned.nodes[oldRoot]!
    const { [oldRoot]: _replaced, ...rest } = cloned.nodes
    const nodes = {
      ...rest,
      [id]: {
        ...root,
        id,
        transform: {
          ...root.transform,
          x: root.transform.x + (n(op, 'dx') ?? 10),
          y: root.transform.y + (n(op, 'dy') ?? 10),
        },
      },
    }
    context.created.push(id)
    return AddSnapshotCommand(
      { roots: [id], nodes, parents: { [id]: parentId } },
      new Map([[id, { parentId, afterId: node.id }]]),
    ).apply(project)
  },
  rename(project, op) {
    const node = nodeOf(project, s(op, 'id')!)
    return SetNodePropsCommand([node.id], { name: s(op, 'name')! }).apply(project)
  },
  setHidden(project, op) {
    nodesOf(project, ids(op))
    return SetNodePropsCommand(ids(op), { visible: !op.hidden }).apply(project)
  },
  setLocked(project, op) {
    nodesOf(project, ids(op))
    return SetNodePropsCommand(ids(op), { locked: !!op.locked }).apply(project)
  },
  reorder(project, op) {
    const node = nodeOf(project, s(op, 'id')!)
    const to = s(op, 'to')
    const at = n(op, 'index')
    if ((to === undefined) === (at === undefined)) throw new OpError('give either to or index')
    const parentId = findParentId(project, node.id)
    const siblings = parentId
      ? (project.nodes[parentId] as { children: NodeId[] }).children
      : project.rootIds
    const current = siblings.indexOf(node.id)
    const index =
      at ??
      (to === 'front'
        ? siblings.length - 1
        : to === 'back'
          ? 0
          : to === 'forward'
            ? Math.min(siblings.length - 1, current + 1)
            : Math.max(0, current - 1))
    return ReorderCommand(node.id, parentId, index).apply(project)
  },
  group(project, op, context) {
    nodesOf(project, ids(op))
    const id = freshId(project, op.id, 'group')
    const next = GroupCommand(
      ids(op),
      // as the editor's own Group command makes it
      createGroup({ id, name: s(op, 'name') ?? 'Group' }),
    ).apply(project)
    context.created.push(id)
    return unchanged(project, next, 'these layers cannot be grouped (a group with its own layer?)')
  },
  ungroup(project, op) {
    const group = groupOf(project, s(op, 'id')!)
    return UngroupCommand(group.id).apply(project)
  },
  moveInto(project, op) {
    const parent = op.parent as string | null
    if (parent !== null) groupOf(project, parent)
    let next = project
    let index = n(op, 'index')
    for (const node of nodesOf(project, ids(op))) {
      if (parent !== null && (node.id === parent || isInside(next, parent, node.id)))
        throw new OpError(`"${node.id}" cannot go inside itself`)
      next = ReorderCommand(node.id, parent, index ?? Number.POSITIVE_INFINITY).apply(next)
      if (index !== undefined) index += 1
    }
    return next
  },
  setStyle(project, op) {
    if (op.fill === undefined && op.stroke === undefined && op.opacity === undefined)
      throw new OpError('give fill, stroke or opacity')
    let next = project
    for (const node of nodesOf(project, ids(op))) {
      const patch: NodePropsPatch = defined({
        opacity: n(op, 'opacity'),
        ...(op.fill !== undefined ? { fill: paintOf(op.fill) } : {}),
        ...(op.stroke !== undefined ? { stroke: strokeOf(op.stroke, node.stroke) } : {}),
      })
      next = SetNodePropsCommand([node.id], patch).apply(next)
    }
    return next
  },
  transform(project, op) {
    let next = project
    for (const node of nodesOf(project, ids(op))) {
      const t = node.transform
      const patch: Partial<Transform> = defined({
        x: (n(op, 'x') ?? t.x) + (n(op, 'dx') ?? 0),
        y: (n(op, 'y') ?? t.y) + (n(op, 'dy') ?? 0),
        rotation: n(op, 'rotation'),
        scaleX: n(op, 'scaleX'),
        scaleY: n(op, 'scaleY'),
      })
      next = SetNodePropsCommand([node.id], { transform: patch }).apply(next)
    }
    return next
  },
  align(project, op) {
    nodesOf(project, ids(op))
    return alignNodes(project, ids(op), op.to as AlignMode)
  },
  distribute(project, op) {
    nodesOf(project, ids(op))
    return distributeNodes(project, ids(op), op.axis as 'horizontal' | 'vertical')
  },
  setPath(project, op) {
    const node = nodeOf(project, s(op, 'id')!)
    if (node.type !== 'path')
      throw new OpError(`"${node.id}" is a ${node.type}; turn it into a path with toPath first`)
    checkPathData(s(op, 'd')!)
    return SetNodePropsCommand([node.id], { d: s(op, 'd')! }).apply(project)
  },
  toPath(project, op) {
    const wrong = nodesOf(project, ids(op)).filter((node) => !isConvertibleToPath(node))
    if (wrong.length)
      throw new OpError(
        `only rectangles, ellipses, lines and polygons become paths; ${wrong
          .map((node) => `"${node.id}" is a ${node.type}`)
          .join(', ')}`,
      )
    return ConvertToPathCommand(project, ids(op))!.apply(project)
  },
  boolean(project, op, context) {
    nodesOf(project, ids(op))
    if (new Set(ids(op)).size !== ids(op).length) throw new OpError('ids repeat a shape')
    if (!context.clip) throw new OpError('the boolean op needs the async batch runner')
    const id = freshId(project, op.id, 'path')
    context.created.push(id)
    return booleanShapes(
      project,
      ids(op),
      op.mode as (typeof BOOLEAN_MODES)[number],
      context.clip,
      {
        id,
        ...defined({ name: s(op, 'name') }),
      },
    )
  },
  setTiming(project, op) {
    if (op.duration === undefined && op.fps === undefined && op.loop === undefined)
      throw new OpError('give duration, fps or loop')
    return SetProjectTimingCommand(
      defined({
        duration: n(op, 'duration'),
        fps: n(op, 'fps'),
        loop: op.loop as boolean | undefined,
      }),
    ).apply(project)
  },
  setKeys(project, op) {
    const target = keyTarget(project, op)
    const prop = op.property as AnimatableProperty
    let next = project
    for (const key of op.keys as { time: number; value: unknown; easing?: unknown }[]) {
      if (key.time > project.duration)
        throw new OpError(
          `a key at ${key.time} ms is past the duration (${project.duration} ms); lengthen it with setTiming first`,
          'out_of_range',
          { valid_range: [0, project.duration] },
        )
      const value = keyValue(next, target, prop, key.value)
      next = SetKeyframeCommand(target, prop, key.time, value).apply(next)
      const keyframe = keyAt(next, target, prop, key.time)
      next = SetKeyframeEasingCommand([keyframe.id], easingOf(key.easing)).apply(next)
    }
    return next
  },
  moveKey(project, op) {
    const target = keyTarget(project, op)
    const prop = op.property as AnimatableProperty
    const key = keyAt(project, target, prop, n(op, 'time')!)
    const to = n(op, 'to')!
    if (to > project.duration)
      throw new OpError(`${to} ms is past the duration (${project.duration} ms)`, 'out_of_range', {
        valid_range: [0, project.duration],
      })
    return MoveKeyframesCommand([key.id], to - key.time).apply(project)
  },
  removeKeys(project, op) {
    const target = keyTarget(project, op)
    const prop = op.property as AnimatableProperty
    const keys = (op.times as number[]).map((at) => keyAt(project, target, prop, at).id)
    return RemoveKeyframesCommand(keys).apply(project)
  },
  removeTrack(project, op) {
    const target = keyTarget(project, op)
    const prop = op.property as AnimatableProperty
    const track = trackOf(project, target, prop)
    if (!track) throw new OpError(`no ${prop} track to remove`, 'target_not_found')
    return { ...project, tracks: project.tracks.filter((candidate) => candidate !== track) }
  },
  addBone(project, op, context) {
    const parent = s(op, 'parent')
    if (parent !== undefined) boneOf(project, parent)
    const id = freshId(project, op.id, 'bone')
    const from = op.from as Vec2
    const to = (op.to as Vec2 | undefined) ?? from
    const count = Object.keys(project.bones ?? {}).length
    context.created.push(id)
    return addBone(project, {
      id,
      name: s(op, 'name') ?? `Bone ${count + 1}`,
      parentId: parent ?? null,
      from: { x: from.x, y: from.y },
      to: { x: to.x, y: to.y },
    })
  },
  setBone(project, op) {
    const bone = boneOf(project, s(op, 'id')!)
    let next = project
    if (op.name !== undefined) next = renameBone(next, bone.id, s(op, 'name')!)
    const patch = defined({
      x: n(op, 'x'),
      y: n(op, 'y'),
      rotation: n(op, 'rotation'),
      length: n(op, 'length'),
    })
    if (Object.keys(patch).length)
      next = setBoneSetup(next, bone.id, patch, { carry: op.carry !== false })
    return next
  },
  removeBone(project, op) {
    const bone = boneOf(project, s(op, 'id')!)
    return removeBone(project, bone.id)
  },
  reparentBone(project, op) {
    const bone = boneOf(project, s(op, 'id')!)
    const parent = op.parent as BoneId | null
    if (parent !== null) {
      boneOf(project, parent)
      if (parent === bone.id || isBoneDescendant(project, parent, bone.id))
        throw new OpError(`"${parent}" is "${bone.id}" or under it; a bone cannot go under itself`)
    }
    return reparentBone(project, bone.id, parent)
  },
  attach(project, op) {
    nodesOf(project, ids(op))
    const bone = boneOf(project, s(op, 'bone')!)
    return attachNodes(project, ids(op), bone.id)
  },
  detach(project, op) {
    nodesOf(project, ids(op))
    return detachNodes(project, ids(op))
  },
  addIk(project, op, context) {
    const bone = boneOf(project, s(op, 'bone')!)
    const taken = usedIds(project)
    const id = freshId(project, op.id, 'ik', taken)
    taken.add(id)
    const targetId = freshId(project, op.target, 'target', taken)
    const next = addIk(project, {
      id,
      targetId,
      boneId: bone.id,
      ...(op.oneBone === true ? { oneBone: true } : {}),
    })
    if (next === project)
      throw new OpError(`"${bone.id}" or its parent already has IK; remove that constraint first`)
    context.created.push(id, targetId)
    return next
  },
  removeIk(project, op) {
    return removeIk(project, ikOf(project, s(op, 'id')!).id)
  },
  flipBend(project, op) {
    const ik = ikOf(project, s(op, 'id')!)
    if (ik.boneIds.length !== 2) throw new OpError('only a two-bone limb has a bend to flip')
    return flipIkBend(project, ik.id)
  },
  setArtboard(project, op) {
    if (op.width === undefined && op.height === undefined && op.background === undefined)
      throw new OpError('give width, height or background')
    return {
      ...project,
      ...defined({
        width: n(op, 'width'),
        height: n(op, 'height'),
        background: s(op, 'background')?.toLowerCase(),
      }),
    }
  },
}

function isInside(project: Project, id: NodeId, ancestorId: NodeId): boolean {
  let parent = findParentId(project, id)
  const seen = new Set<NodeId>()
  while (parent && !seen.has(parent)) {
    if (parent === ancestorId) return true
    seen.add(parent)
    parent = findParentId(project, parent)
  }
  return false
}

// ── what a batch changed ───────────────────────────────────────────────

/** The ids a batch added, removed or changed, for the result the model reads. */
export interface SvgChanges {
  added?: string[]
  removed?: string[]
  changed?: string[]
  bones?: { added?: string[]; removed?: string[]; changed?: string[] }
  tracks?: number
  artboard?: true
}

function diffRecords<T>(
  before: Record<string, T> | undefined,
  after: Record<string, T> | undefined,
) {
  const was = before ?? {}
  const now = after ?? {}
  const added = Object.keys(now).filter((id) => !(id in was))
  const removed = Object.keys(was).filter((id) => !(id in now))
  const changed = Object.keys(now).filter((id) => id in was && was[id] !== now[id])
  return defined({
    added: added.length ? added : undefined,
    removed: removed.length ? removed : undefined,
    changed: changed.length ? changed : undefined,
  })
}

export function svgChanges(before: Project, after: Project): SvgChanges {
  const nodes = diffRecords(before.nodes, after.nodes)
  const bones = diffRecords(before.bones, after.bones)
  const tracksChanged =
    after.tracks.length !== before.tracks.length ||
    after.tracks.some((track, i) => track !== before.tracks[i])
  const out: SvgChanges = { ...nodes }
  if (Object.keys(bones).length || before.ik !== after.ik) out.bones = bones
  if (tracksChanged) out.tracks = after.tracks.length
  if (
    before.width !== after.width ||
    before.height !== after.height ||
    before.background !== after.background ||
    before.fps !== after.fps ||
    before.duration !== after.duration ||
    before.loop !== after.loop
  )
    out.artboard = true
  return out
}
