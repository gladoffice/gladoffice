// SPDX-License-Identifier: Apache-2.0
import { SCENE_CLIP } from '../anim/model'
import type { SceneOp } from './types'

/** each operation's usage line: `SceneOpError` names it, `./agent`'s catalog shows it */
export const USAGE: Record<SceneOp['op'], string> = {
  add: "{ op: 'add', node: { kind, ...fields, position?, rotation?, scale? }, parent?, index?, id? }",
  remove: "{ op: 'remove', id }",
  duplicate: "{ op: 'duplicate', id, newId? }",
  move: "{ op: 'move', id, parent?, index? }",
  transform:
    "{ op: 'transform', id, position?: [x, y, z], rotation?: [x, y, z] (degrees), scale?: [x, y, z] }",
  rename: "{ op: 'rename', id, name }",
  visible: "{ op: 'visible', id, visible: true | false }",
  set: "{ op: 'set', id, params: { name: value } } (primitive sizes, recipe values, light or camera properties)",
  material:
    "{ op: 'material', id, material: { color?, metalness?, roughness?, emissive?, emissiveIntensity?, opacity?, doubleSided?, map? }, slot? }",
  scene:
    "{ op: 'scene', background?: '#rrggbb' | null, ambient?, ambientColor?, activeCamera?: id | null }",
  key: "{ op: 'key', id, property, time (seconds), value? (the present value when left out), ease?: 'linear' | 'step' | 'smooth' } (properties: position, rotation, scale, visible; a primitive's color, opacity, emissiveIntensity; a light's color, intensity; a camera's fov; a model's morph:<name>)",
  unkey: "{ op: 'unkey', id, property, time }",
  retime: "{ op: 'retime', id, property, from (seconds), to (seconds) }",
  clip: `{ op: 'clip', clip: '${SCENE_CLIP}' | clip id, name?, start?, end?, loop?, speed?, playing? } (the scene clip takes only name)`,
  clipRemove: "{ op: 'clipRemove', clip: clip id }",
  duration: "{ op: 'duration', seconds? (1 to 600), fps?: 24 | 25 | 30 | 60 }",
  mesh: "{ op: 'mesh', id, part?: n (a model's mesh, from 0), edit?: { tool, params?, selection } } (an edit of the node's mesh; a primitive or recipe becomes a plain mesh first, in the same step)",
  boolean:
    "{ op: 'boolean', a: id, b: id, mode: 'union' | 'subtract' | 'intersect' } (a becomes one mesh: b joined to it, cut from it or intersected with it; b is removed)",
}

/** a rejected batch: the operation's index, the reason and the operation's usage */
export class SceneOpError extends Error {
  constructor(
    readonly index: number,
    readonly op: string,
    readonly reason: string,
  ) {
    const usage = USAGE[op as SceneOp['op']] ?? `one of ${Object.keys(USAGE).join(', ')}`
    super(`operation ${index} (${op || 'unknown'}): ${reason}. Usage: ${usage}`)
    this.name = 'SceneOpError'
  }
  get usage() {
    return USAGE[this.op as SceneOp['op']] ?? ''
  }
}
