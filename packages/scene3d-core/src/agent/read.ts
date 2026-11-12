// SPDX-License-Identifier: Apache-2.0
/**
 * `readScene` (docs/spec/scene3d.md, AI and outside agents): the described tree and the
 * scene settings for a model, compact: numbers rounded to 3 decimals, default transforms
 * left out, and past a node limit the rest counted with a note.
 */
import type { SceneDoc } from '../doc/doc'
import type {
  CameraProps,
  LightProps,
  MaterialSpec,
  NodeKind,
  PrimitiveShape,
  SceneNode,
  SceneSettings,
  Vec3,
} from '../doc/types'
import { triangles } from '../io/stats'

/** nodes `readScene` lists before it counts the rest */
export const READ_NODE_LIMIT = 200

export interface ReadNode {
  id: string
  kind: NodeKind
  name: string
  /** only when hidden */
  hidden?: true
  /** left out at [0, 0, 0] */
  position?: Vec3
  /** degrees; left out at [0, 0, 0] */
  rotation?: Vec3
  /** left out at [1, 1, 1] */
  scale?: Vec3
  shape?: PrimitiveShape
  params?: Record<string, number>
  /** the recipe's name */
  recipe?: string
  /** without the fields at their off values */
  material?: MaterialSpec
  slots?: string[]
  /** without the fields its type does not use */
  light?: Partial<LightProps>
  camera?: CameraProps
  /** a group's nodes; left out when empty */
  children?: ReadNode[]
}

export interface SceneRead {
  scene: SceneSettings
  /** every node of the scene (or of the node read) */
  nodes: number
  triangles: number
  tree: ReadNode[]
  /** nodes past the limit, not listed */
  more?: number
  note?: string
}

export interface ReadOptions {
  /** only this node and its children */
  node?: string
  /** nodes listed at most (default READ_NODE_LIMIT) */
  limit?: number
}

const r3 = (n: number) => {
  const r = Math.round(n * 1000) / 1000
  return r === 0 ? 0 : r
}
const vec = (v: Vec3): Vec3 => [r3(v[0]), r3(v[1]), r3(v[2])]
const all = (v: Vec3, n: number) => v.every((x) => x === n)
const rounded = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? r3(v) : v])) as T

/** a material without the fields at their off values (no emission, opaque, one-sided, no picture, not metal) */
function material(m: MaterialSpec): MaterialSpec {
  const out = rounded(m)
  if (out.emissive === '#000000') {
    delete out.emissive
    delete out.emissiveIntensity
  }
  if (out.metalness === 0) delete out.metalness
  if (out.opacity === 1) delete out.opacity
  if (out.doubleSided === false) delete out.doubleSided
  if (out.map === null) delete out.map
  return out
}

/** a light without the fields its type does not use, and without shadows when off */
function light(l: LightProps): Partial<LightProps> {
  const out: Partial<LightProps> = rounded(l)
  if (l.light !== 'spot') {
    delete out.angle
    delete out.penumbra
  }
  if (l.light === 'directional' || out.range === 0) delete out.range
  if (!out.castShadow) delete out.castShadow
  return out
}

const count = (nodes: SceneNode[]): number =>
  nodes.reduce((sum, n) => sum + 1 + count(n.children), 0)

function find(nodes: SceneNode[], id: string): SceneNode | undefined {
  for (const n of nodes) {
    if (n.id === id) return n
    const inner = find(n.children, id)
    if (inner) return inner
  }
  return undefined
}

/** the scene for a model; throws `no node "<id>"` for an unknown `node` */
export function readScene(doc: SceneDoc, options: ReadOptions = {}): SceneRead {
  const limit = Math.max(1, options.limit ?? READ_NODE_LIMIT)
  let roots = doc.describe()
  let tris: number
  if (options.node !== undefined) {
    const one = find(roots, options.node)
    if (!one) throw new Error(`no node "${options.node}"`)
    roots = [one]
    tris = triangles(doc.node(options.node)!)
  } else tris = triangles(doc.root)
  let listed = 0
  const compact = (n: SceneNode): ReadNode => {
    listed++
    const out: ReadNode = { id: n.id, kind: n.kind, name: n.name }
    if (!n.visible) out.hidden = true
    const position = vec(n.position)
    const rotation = vec(n.rotation)
    const scale = vec(n.scale)
    if (!all(position, 0)) out.position = position
    if (!all(rotation, 0)) out.rotation = rotation
    if (!all(scale, 1)) out.scale = scale
    if (n.shape) out.shape = n.shape
    if (n.recipe !== undefined) out.recipe = n.recipe
    if (n.params) out.params = rounded(n.params)
    if (n.material) out.material = material(n.material)
    if (n.slots) out.slots = n.slots
    if (n.light) out.light = light(n.light)
    if (n.camera) out.camera = rounded(n.camera)
    const children = take(n.children)
    if (children.length) out.children = children
    return out
  }
  const take = (nodes: SceneNode[]): ReadNode[] => {
    const out: ReadNode[] = []
    for (const n of nodes) {
      if (listed >= limit) break
      out.push(compact(n))
    }
    return out
  }
  const tree = take(roots)
  const nodes = count(roots)
  const read: SceneRead = { scene: doc.scene, nodes, triangles: tris, tree }
  if (nodes > listed) {
    read.more = nodes - listed
    read.note = `${read.more} more node(s) not listed: read one group with node "<id>"`
  }
  return read
}
