// SPDX-License-Identifier: Apache-2.0
/**
 * The scene operation catalog (docs/spec/scene3d.md, AI and outside agents): one group,
 * `ops`, with every operation of `SceneDoc.apply`. Its signature is the usage line that
 * `SceneOpError` names (`OP_USAGE` of `./doc`); the fields are a JSON schema for the
 * guide and for the field check of `applyOps`.
 */
import type { JsonSchema, OpCatalogBody, OpEntry } from '@gladoffice/platform/op-catalog'
import { OP_USAGE, primitiveDefaults, type SceneOp } from '../doc/index'

export type SceneOpName = SceneOp['op']

const vec3 = (description: string): JsonSchema => ({
  type: 'array',
  items: { type: 'number' },
  description,
})
const id = (description = 'a node id from scene_read'): JsonSchema => ({
  type: 'string',
  description,
})
const PLACEMENT = {
  position: vec3('[x, y, z] metres; Y is up'),
  rotation: vec3('[x, y, z] degrees, Euler XYZ'),
  scale: vec3('[x, y, z]'),
}
const MATERIAL: JsonSchema = {
  type: 'object',
  properties: {
    color: { type: 'string', description: '#rrggbb' },
    metalness: { type: 'number', description: '0 to 1' },
    roughness: { type: 'number', description: '0 to 1' },
    emissive: { type: 'string', description: '#rrggbb' },
    emissiveIntensity: { type: 'number' },
    opacity: { type: 'number', description: '0 to 1' },
    doubleSided: { type: 'boolean' },
    map: { type: ['string', 'null'], description: 'a picture asset id, or null for none' },
  },
}
const SHAPE_PARAMS = Object.entries(primitiveDefaults)
  .map(([shape, p]) => `${shape} (${Object.keys(p).join(', ')})`)
  .join(', ')

const NODE: JsonSchema = {
  type: 'object',
  description: `one of: {kind: "group"}; {kind: "primitive", shape, params?, material?}, shapes and params ${SHAPE_PARAMS}, segments 8 to 128; {kind: "recipe", recipe, params?} where recipe is a recipe object (guide recipe) or a gallery id (guide gallery); {kind: "model", asset}; {kind: "light", light, color?, intensity?, range?, angle?, penumbra?, castShadow?}; {kind: "camera", camera, fov?, size?, near?, far?}. Every kind takes name?, position?, rotation?, scale?`,
  properties: {
    kind: { enum: ['group', 'primitive', 'recipe', 'model', 'light', 'camera'] },
    name: { type: 'string' },
    shape: { enum: Object.keys(primitiveDefaults) },
    params: {
      type: 'object',
      description: 'primitive sizes in metres, or recipe parameter values',
      additionalProperties: { type: 'number' },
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
    light: { enum: ['directional', 'point', 'spot'] },
    camera: { enum: ['perspective', 'orthographic'] },
    color: { type: 'string', description: 'light: #rrggbb' },
    intensity: { type: 'number' },
    range: { type: 'number', description: 'metres, 0 for no limit' },
    angle: { type: 'number', description: "degrees, a spot's half angle" },
    penumbra: { type: 'number', description: '0 to 1' },
    castShadow: { type: 'boolean' },
    fov: { type: 'number', description: 'degrees, vertical' },
    size: { type: 'number', description: "metres, an orthographic view's height" },
    near: { type: 'number' },
    far: { type: 'number' },
    ...PLACEMENT,
  },
  required: ['kind'],
}

interface OpDef {
  note: string
  properties: Record<string, JsonSchema>
  required: string[]
  examples?: string[]
}

const DEFS: Record<SceneOpName, OpDef> = {
  add: {
    note: 'adds a node; without id the document mints one (n1, n2, …). A light or camera without rotation faces the origin.',
    properties: {
      node: NODE,
      parent: { type: ['string', 'null'], description: 'a group id; left out or null: the scene' },
      index: { type: 'integer', description: "place among the parent's nodes" },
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
    note: 'removes a node and its children',
    properties: { id: id() },
    required: ['id'],
  },
  duplicate: {
    note: 'a copy beside the original, with its own geometry and material',
    properties: { id: id(), newId: id('the id of the copy') },
    required: ['id'],
  },
  move: {
    note: 'a new parent or order; the world transform stays',
    properties: {
      id: id(),
      parent: { type: ['string', 'null'], description: 'a group id, or null for the scene' },
      index: { type: 'integer' },
    },
    required: ['id'],
  },
  transform: {
    note: 'sets the local transform',
    properties: { id: id(), ...PLACEMENT },
    required: ['id'],
    examples: ['{"op":"transform","id":"n2","position":[1,0,-2],"rotation":[0,45,0]}'],
  },
  rename: {
    note: 'the name shown in the outliner and written to the file',
    properties: { id: id(), name: { type: 'string' } },
    required: ['id', 'name'],
  },
  visible: {
    note: 'shows or hides a node',
    properties: { id: id(), visible: { type: 'boolean' } },
    required: ['id', 'visible'],
  },
  set: {
    note: "primitive sizes, recipe parameter values (within the recipe's min and max), light properties (color, intensity, range, angle, penumbra, castShadow) or camera properties (camera, fov, size, near, far)",
    properties: {
      id: id(),
      params: { type: 'object', additionalProperties: { type: ['number', 'string', 'boolean'] } },
    },
    required: ['id', 'params'],
    examples: ['{"op":"set","id":"n1","params":{"height":0.5}}'],
  },
  material: {
    note: 'the material of a primitive; on a model, of the slot named (scene_read lists slots) or of all',
    properties: { id: id(), material: MATERIAL, slot: { type: 'string' } },
    required: ['id', 'material'],
    examples: ['{"op":"material","id":"n1","material":{"color":"#c92a2a","roughness":0.4}}'],
  },
  scene: {
    note: 'scene settings: background colour (null: none), ambient light, the render camera',
    properties: {
      background: { type: ['string', 'null'], description: '#rrggbb, or null' },
      ambient: { type: 'number', description: '0 or more' },
      ambientColor: { type: 'string', description: '#rrggbb' },
      activeCamera: { type: ['string', 'null'], description: 'a camera id, or null' },
    },
    required: [],
  },
  // modelling (Phase 2: modelling)
  mesh: {
    note: "an edit of a node's mesh: tool (transform, extrude, inset, bevel, loopCut, merge, delete, dissolve, fill, subdivide, flip, recalcNormals, shade), params and the selection it acts on, by the vertex and face numbers of the node's present mesh. A primitive or recipe becomes a plain mesh (a model node) first, in the same step; without edit it only does that",
    properties: {
      id: id(),
      part: { type: 'integer', description: "a model's mesh, from 0 (default 0)" },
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
    note: 'a becomes one mesh: b joined to it (union), cut from it (subtract) or intersected with it; b is removed',
    properties: { a: id(), b: id(), mode: { enum: ['union', 'subtract', 'intersect'] } },
    required: ['a', 'b', 'mode'],
    examples: ['{"op":"boolean","a":"n1","b":"n2","mode":"subtract"}'],
  },
}

/** every operation, in the catalog's order */
export const SCENE_OP_NAMES = Object.keys(DEFS) as SceneOpName[]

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
    domain: 'scene',
    groups: [
      {
        name: 'ops',
        summary: 'every scene operation: add, remove, move, transform, set, material, scene…',
        ops: [...SCENE_OP_NAMES],
      },
    ],
    ops: SCENE_OP_NAMES.map((op): OpEntry => ({
      op,
      group: 'ops',
      signature: OP_USAGE[op],
      note: DEFS[op].note,
      schema: sceneOpSchema(op),
      ...(DEFS[op].examples ? { examples: DEFS[op].examples } : {}),
    })),
  }
  return cached
}
