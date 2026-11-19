// SPDX-License-Identifier: Apache-2.0
/**
 * The scene operation catalog (docs/spec/scene3d.md, AI and outside agents): the group
 * `ops` with the scene's operations, the group `animation` with the keys, clips and
 * duration, and the group `modelling` with `mesh` and `boolean` (every operation of
 * `SceneDoc.apply`). Its signature is the usage line that
 * `SceneOpError` names (`OP_USAGE` of `./doc`); the fields are a JSON schema for the
 * guide and for the field check of `applyOps`.
 */
import type { JsonSchema, OpCatalogBody, OpEntry } from '@gladoffice/platform/op-catalog'
import { OP_USAGE, primitiveDefaults, type SceneOp } from '../doc/index'
import { ANIM_LIMITS, FRAME_RATES } from '../anim/types'

export type SceneOpName = SceneOp['op']
/** the catalog's groups, as `guide("3d", <group>)` names them */
export type SceneOpGroup = 'ops' | 'animation' | 'modelling'

const vec3 = (description: string, item: string): JsonSchema => ({
  type: 'array',
  items: { type: 'number', description: item },
  description,
})
const id = (description = 'a node id from model3d_read'): JsonSchema => ({
  type: 'string',
  description,
})
const PLACEMENT = {
  position: vec3('[x, y, z] metres; Y is up', 'metres, any'),
  rotation: vec3('[x, y, z] degrees, Euler XYZ', 'degrees, any'),
  scale: vec3('[x, y, z]', 'factor, any (1 the original size)'),
}
const MATERIAL: JsonSchema = {
  type: 'object',
  properties: {
    color: { type: 'string', description: '#rrggbb' },
    metalness: { type: 'number', description: '0 to 1' },
    roughness: { type: 'number', description: '0 to 1' },
    emissive: { type: 'string', description: '#rrggbb' },
    emissiveIntensity: {
      type: 'number',
      description: 'glow strength as a multiple, 0 or more (default 1)',
      minimum: 0,
    },
    opacity: { type: 'number', description: '0 to 1' },
    doubleSided: { type: 'boolean' },
    map: { type: ['string', 'null'], description: 'an image asset id, or null for none' },
  },
}
const SHAPE_PARAMS = Object.entries(primitiveDefaults)
  .map(([shape, p]) => `${shape} (${Object.keys(p).join(', ')})`)
  .join(', ')

const NODE: JsonSchema = {
  type: 'object',
  description: `one of: {kind: "group"}; {kind: "primitive", shape, params?, material?}, shapes and params ${SHAPE_PARAMS}, segments 8 to 128; {kind: "recipe", recipe, params?} where recipe is a recipe object (guide recipe) or a gallery id (guide gallery); {kind: "model", asset} or {kind: "model", library} (an id of model3d_library_search); {kind: "light", light, color?, intensity?, range?, angle?, penumbra?, castShadow?}; {kind: "camera", camera, fov?, size?, near?, far?}. Every kind takes name?, position?, rotation?, scale?`,
  properties: {
    kind: { enum: ['group', 'primitive', 'recipe', 'model', 'light', 'camera'] },
    name: { type: 'string' },
    shape: { enum: Object.keys(primitiveDefaults) },
    params: {
      type: 'object',
      description: 'primitive sizes in metres, or recipe parameter values',
      additionalProperties: {
        type: 'number',
        description:
          "sizes in metres, more than 0; segments a count, 8 to 128; a recipe's values within its min and max",
      },
    },
    material: MATERIAL,
    recipe: {
      type: ['object', 'string'],
      description: 'a recipe object (guide recipe), or the id of a gallery recipe (guide gallery)',
    },
    asset: {
      type: 'string',
      description: 'a model asset id; on the command line, a .glb, .gltf, .obj or .stl file path',
    },
    library: {
      type: 'string',
      description:
        'a model of the model library by its id (model3d_library_search), in place of asset',
    },
    light: { enum: ['directional', 'point', 'spot'] },
    camera: { enum: ['perspective', 'orthographic'] },
    color: { type: 'string', description: 'light: #rrggbb' },
    intensity: { type: 'number', description: 'light strength as a factor, 0 or more', minimum: 0 },
    range: { type: 'number', description: 'metres, 0 for no limit', minimum: 0 },
    angle: {
      type: 'number',
      description: "degrees, a spot's half angle, more than 0 and at most 90",
      exclusiveMinimum: 0,
      maximum: 90,
    },
    penumbra: { type: 'number', description: '0 to 1', minimum: 0, maximum: 1 },
    castShadow: { type: 'boolean' },
    fov: { type: 'number', description: 'degrees, vertical, 1 to 179', minimum: 1, maximum: 179 },
    size: {
      type: 'number',
      description: "metres, an orthographic view's height, more than 0",
      exclusiveMinimum: 0,
    },
    near: { type: 'number', description: 'metres, more than 0', exclusiveMinimum: 0 },
    far: { type: 'number', description: 'metres, more than near', exclusiveMinimum: 0 },
    ...PLACEMENT,
  },
  required: ['kind'],
}

const PROPERTY: JsonSchema = {
  type: 'string',
  description:
    "position, rotation, scale, visible; a primitive's color, opacity, emissiveIntensity; a light's color, intensity; a perspective camera's fov; a model's morph:<target name>",
}
const TIME: JsonSchema = {
  type: 'number',
  description: "seconds from the start of the scene clip, 0 to the clip's duration",
  minimum: 0,
}

interface OpDef {
  group: SceneOpGroup
  note: string
  properties: Record<string, JsonSchema>
  required: string[]
  examples?: string[]
}

const DEFS: Record<SceneOpName, OpDef> = {
  add: {
    group: 'ops',
    note: 'adds a node; without id the document mints one (n1, n2, …). A light or camera without rotation faces the origin.',
    properties: {
      node: NODE,
      parent: { type: ['string', 'null'], description: 'a group id; left out or null: the scene' },
      index: {
        type: 'integer',
        description: "0-based place among the parent's nodes (default: last)",
        minimum: 0,
      },
      id: id('the new node id (letters, digits, - and _), when the batch refers to it later'),
    },
    required: ['node'],
    examples: [
      '{"op":"add","node":{"kind":"primitive","shape":"box","params":{"width":2},"material":{"color":"#4c6ef5"},"position":[0,0,0]}}',
      '{"op":"add","id":"table","node":{"kind":"recipe","recipe":"table","params":{"width":1.6}}}',
      '{"op":"add","node":{"kind":"light","light":"directional","intensity":2,"position":[3,5,4]}}',
    ],
  },
  remove: {
    group: 'ops',
    note: 'removes a node and its children',
    properties: { id: id() },
    required: ['id'],
  },
  duplicate: {
    group: 'ops',
    note: 'a copy beside the original, with its own geometry and material',
    properties: { id: id(), newId: id('the id of the copy') },
    required: ['id'],
  },
  move: {
    group: 'ops',
    note: 'a new parent or order; the world transform stays',
    properties: {
      id: id(),
      parent: { type: ['string', 'null'], description: 'a group id, or null for the scene' },
      index: {
        type: 'integer',
        description: "0-based place among the parent's nodes (default: last)",
        minimum: 0,
      },
    },
    required: ['id'],
  },
  transform: {
    group: 'ops',
    note: 'sets the local transform',
    properties: { id: id(), ...PLACEMENT },
    required: ['id'],
    examples: ['{"op":"transform","id":"n2","position":[1,0,-2],"rotation":[0,45,0]}'],
  },
  rename: {
    group: 'ops',
    note: 'the name shown in the outliner and written to the file',
    properties: { id: id(), name: { type: 'string' } },
    required: ['id', 'name'],
  },
  visible: {
    group: 'ops',
    note: 'shows or hides a node',
    properties: { id: id(), visible: { type: 'boolean' } },
    required: ['id', 'visible'],
  },
  set: {
    group: 'ops',
    note: "primitive sizes, recipe parameter values (within the recipe's min and max), light properties (color, intensity, range, angle, penumbra, castShadow) or camera properties (camera, fov, size, near, far)",
    properties: {
      id: id(),
      params: {
        type: 'object',
        additionalProperties: {
          type: ['number', 'string', 'boolean'],
          description:
            'numbers: sizes in metres (more than 0), segments a count 8 to 128, fov 1 to 179 and angle in degrees, intensity a factor 0 or more, penumbra 0 to 1; recipe values within their min and max',
        },
      },
    },
    required: ['id', 'params'],
    examples: ['{"op":"set","id":"n1","params":{"height":0.5}}'],
  },
  material: {
    group: 'ops',
    note: 'the material of a primitive; on a model or a recipe, of the slot named (model3d_read lists slots) or of all; a recipe keeps it through set (its parameters) and keeps its recipe',
    properties: { id: id(), material: MATERIAL, slot: { type: 'string' } },
    required: ['id', 'material'],
    examples: ['{"op":"material","id":"n1","material":{"color":"#c92a2a","roughness":0.4}}'],
  },
  scene: {
    group: 'ops',
    note: 'scene settings: background colour (null: none), ambient light, the render camera',
    properties: {
      background: { type: ['string', 'null'], description: '#rrggbb, or null' },
      ambient: { type: 'number', description: 'light strength as a factor, 0 or more', minimum: 0 },
      ambientColor: { type: 'string', description: '#rrggbb' },
      activeCamera: { type: ['string', 'null'], description: 'a camera id, or null' },
    },
    required: [],
  },
  key: {
    group: 'animation',
    note: 'sets a key of one property of a node in the scene clip; without value it keys the present value; a key at that time keeps its ease. visible keys are always step',
    properties: {
      id: id(),
      property: PROPERTY,
      time: TIME,
      value: {
        type: ['array', 'number', 'boolean', 'string'],
        description:
          '[x, y, z] for position (metres), rotation (degrees) and scale; true or false for visible; #rrggbb for color; a number otherwise (opacity 0 to 1, intensity 0 or more, fov degrees)',
      },
      ease: { enum: ['linear', 'step', 'smooth'], description: 'to the next key (default linear)' },
    },
    required: ['id', 'property', 'time'],
    examples: [
      '{"op":"key","id":"n1","property":"position","time":0,"value":[0,0,0]}',
      '{"op":"key","id":"n1","property":"position","time":2,"value":[3,0,0],"ease":"smooth"}',
    ],
  },
  unkey: {
    group: 'animation',
    note: 'removes a key; the last key of a track removes the track',
    properties: { id: id(), property: PROPERTY, time: TIME },
    required: ['id', 'property', 'time'],
  },
  retime: {
    group: 'animation',
    note: 'moves a key in time, replacing a key at to',
    properties: {
      id: id(),
      property: PROPERTY,
      from: { type: 'number', description: 'seconds: the key to move', minimum: 0 },
      to: { type: 'number', description: "seconds, 0 to the clip's duration", minimum: 0 },
    },
    required: ['id', 'property', 'from', 'to'],
  },
  clip: {
    group: 'animation',
    note: "a model clip's settings: trim (start and end in the clip's own seconds), loop, speed (0.05 to 20), playing with the timeline; the scene clip takes only name",
    properties: {
      clip: {
        type: 'string',
        description: '"scene", or a model clip id (c1, c2, …) from model3d_read',
      },
      name: { type: 'string' },
      start: { type: 'number', description: "seconds, 0 to the clip's length", minimum: 0 },
      end: {
        type: 'number',
        description: "seconds, after start, up to the clip's length",
        minimum: 0,
      },
      loop: { type: 'boolean' },
      speed: {
        type: 'number',
        description: 'playback rate as a multiple, 0.05 to 20',
        minimum: ANIM_LIMITS.minSpeed,
        maximum: ANIM_LIMITS.maxSpeed,
      },
      playing: { type: 'boolean' },
    },
    required: ['clip'],
    examples: ['{"op":"clip","clip":"scene","name":"Turntable"}'],
  },
  clipRemove: {
    group: 'animation',
    note: 'removes a model clip (not the scene clip)',
    properties: { clip: { type: 'string', description: 'a model clip id' } },
    required: ['clip'],
  },
  duration: {
    group: 'animation',
    note: "the scene clip's length and the timeline's frame rate; keys past a shorter length are kept and not played",
    properties: {
      seconds: {
        type: 'number',
        description: 'seconds, 1 to 600',
        minimum: ANIM_LIMITS.minDuration,
        maximum: ANIM_LIMITS.maxDuration,
      },
      fps: { enum: [...FRAME_RATES] },
    },
    required: [],
    examples: ['{"op":"duration","seconds":4,"fps":30}'],
  },
  mesh: {
    group: 'modelling',
    note: "an edit of a node's mesh: tool (transform, extrude, inset, bevel, loopCut, merge, delete, dissolve, fill, subdivide, flip, recalcNormals, shade), params and the selection it acts on, by the vertex and face numbers of the node's present mesh. A primitive or recipe becomes a plain mesh (a model node) first, in the same step; without edit it only does that",
    properties: {
      id: id(),
      part: {
        type: 'integer',
        description: "0-based index of a model's mesh (default 0)",
        minimum: 0,
      },
      edit: {
        type: 'object',
        description:
          '{ tool, params?, selection: { mode: "vertex" | "edge" | "face", verts? | edges?: [[a, b]] | faces? } }',
      },
    },
    required: ['id'],
    examples: [
      '{"op":"mesh","id":"n1","edit":{"tool":"extrude","params":{"distance":0.5},"selection":{"mode":"face","faces":[2]}}}',
    ],
  },
  boolean: {
    group: 'modelling',
    note: 'a becomes one mesh: b joined to it (union), cut from it (subtract) or intersected with it; b is removed',
    properties: { a: id(), b: id(), mode: { enum: ['union', 'subtract', 'intersect'] } },
    required: ['a', 'b', 'mode'],
    examples: ['{"op":"boolean","a":"n1","b":"n2","mode":"subtract"}'],
  },
}

/** every operation, in the catalog's order */
export const SCENE_OP_NAMES = Object.keys(DEFS) as SceneOpName[]

const GROUPS: { name: SceneOpGroup; summary: string }[] = [
  {
    name: 'ops',
    summary: 'the scene: add, remove, move, transform, set, material, scene…',
  },
  {
    name: 'animation',
    summary: 'animation: keys of the scene clip, model clips, duration and frame rate',
  },
  {
    name: 'modelling',
    summary: "modelling: edits of a node's mesh (extrude, bevel, loop cut…) and boolean",
  },
]

/** the operations of one group, in the catalog's order */
export const sceneGroupOps = (group: SceneOpGroup): SceneOpName[] =>
  SCENE_OP_NAMES.filter((op) => DEFS[op].group === group)

/** an operation's fields as JSON schema (with `op`) */
export function sceneOpSchema(name: SceneOpName): JsonSchema {
  const def = DEFS[name]
  return {
    type: 'object',
    properties: { op: { enum: [name] }, ...def.properties },
    required: ['op', ...def.required],
  }
}

/** `Usage: <op> <usage line>`, as a rejected operation names it */
export const sceneUsage = (name: SceneOpName) => `Usage: ${OP_USAGE[name]}`

let cached: OpCatalogBody | undefined
/** the catalog the guide, the CLI, the MCP server and the in-app agent share */
export function sceneOpCatalogBody(): OpCatalogBody {
  cached ??= {
    domain: '3d',
    groups: GROUPS.map((g) => ({ ...g, ops: sceneGroupOps(g.name) })),
    ops: SCENE_OP_NAMES.map((op): OpEntry => ({
      op,
      group: DEFS[op].group,
      signature: OP_USAGE[op],
      note: DEFS[op].note,
      schema: sceneOpSchema(op),
      ...(DEFS[op].examples ? { examples: DEFS[op].examples } : {}),
    })),
  }
  return cached
}
