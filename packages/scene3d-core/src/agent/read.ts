// SPDX-License-Identifier: Apache-2.0
/**
 * `readScene` (docs/spec/scene3d.md, AI and outside agents): the described tree and the
 * scene settings for a model, compact: numbers rounded to 3 decimals, default transforms
 * left out, and past a node limit the rest counted with a note. Animation comes as the
 * model clips and each track's key count; one node's keys in full on request. Models,
 * primitives and recipes carry their world size and bottom corner, the scene its extent.
 */
import { Box3, Color, type Material, type Mesh, type Object3D } from 'three'
import type { AnimKey, AnimProperty, AnimationInfo } from '../anim/types'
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
import { dataOf } from '../doc/nodes'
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
  /** a recipe's material overrides, or a model's materials (colour, metalness, roughness), by slot */
  materials?: Record<string, Partial<MaterialSpec>>
  /** a model's, primitive's or recipe's world bounds: width, height and depth, metres */
  size?: Vec3
  /** the bounds' lowest corner (x, y, z), metres: y is its bottom */
  min?: Vec3
  /** without the fields its type does not use */
  light?: Partial<LightProps>
  camera?: CameraProps
  /** a group's nodes; left out when empty */
  children?: ReadNode[]
}

/** a model clip, without its settings at their defaults (start 0, end its length, looped, speed 1) */
export interface ReadClip {
  id: string
  name: string
  model: string | null
  duration: number
  start?: number
  end?: number
  loop?: false
  speed?: number
  playing: boolean
}

/** a track of the scene clip: its key count and first and last time, or its keys in full */
export interface ReadTrack {
  id: string
  property: AnimProperty
  keys: number | AnimKey[]
  from?: number
  to?: number
}

export interface ReadAnimation {
  /** the scene clip's length, seconds */
  duration: number
  fps: number
  /** the scene clip's name, when not "Scene" */
  name?: string
  /** the model clips; left out when none */
  clips?: ReadClip[]
  /** the scene clip's tracks; left out when none */
  tracks?: ReadTrack[]
}

/** world bounds: width, height and depth, and the lowest corner, metres */
export interface ReadExtent {
  size: Vec3
  min: Vec3
}

export interface SceneRead {
  scene: SceneSettings
  /** the bounds of every model, primitive and recipe read; left out when there is none */
  extent?: ReadExtent
  /** every node of the scene (or of the node read) */
  nodes: number
  triangles: number
  tree: ReadNode[]
  /** nodes past the limit, not listed */
  more?: number
  note?: string
  /** left out for a scene without animation (no track, no model clip, the default length and rate) */
  animation?: ReadAnimation
}

export interface ReadOptions {
  /** only this node and its children */
  node?: string
  /** this node's tracks with every key (an unknown id throws) */
  keys?: string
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

const SOLID = new Set<NodeKind>(['model', 'primitive', 'recipe'])

const extentOf = (box: Box3): ReadExtent => ({
  size: vec([box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z]),
  min: vec([box.min.x, box.min.y, box.min.z]),
})

/** a model's materials by slot: colour, metalness and roughness (as `material` writes them) */
function modelMaterials(object: Object3D): Record<string, Partial<MaterialSpec>> {
  const out: Record<string, Partial<MaterialSpec>> = {}
  object.traverse((node) => {
    const m = (node as Mesh).material
    if (!m) return
    for (const one of (Array.isArray(m) ? m : [m]) as (Material & {
      color?: Color
      metalness?: number
      roughness?: number
    })[]) {
      if (one.name in out) continue
      const spec: Partial<MaterialSpec> = {}
      if (one.color instanceof Color) spec.color = `#${one.color.getHexString()}`
      if (one.metalness) spec.metalness = r3(one.metalness)
      if (one.roughness !== undefined) spec.roughness = r3(one.roughness)
      out[one.name] = spec
    }
  })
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

const roundValue = (v: AnimKey['value']): AnimKey['value'] =>
  Array.isArray(v) ? vec(v) : typeof v === 'number' ? r3(v) : v

/**
 * The animation part: the clips of the models in `ids` (all when undefined), and the tracks
 * of those nodes with their key counts, or every key for the node `keys`.
 */
function animation(
  info: AnimationInfo,
  ids: Set<string> | undefined,
  keys: string | undefined,
): ReadAnimation | undefined {
  const clips = info.clips.filter(
    (c) => !c.scene && (!ids || (c.model !== null && ids.has(c.model))),
  )
  const tracks = info.tracks.filter((t) => !ids || ids.has(t.id) || t.id === keys)
  const scene = info.clips[0]!
  if (
    !clips.length &&
    !tracks.length &&
    keys === undefined &&
    info.duration === 5 &&
    info.fps === 30 &&
    scene.name === 'Scene'
  )
    return undefined
  const out: ReadAnimation = { duration: r3(info.duration), fps: info.fps }
  if (scene.name !== 'Scene') out.name = scene.name
  if (clips.length)
    out.clips = clips.map((c) => {
      const clip: ReadClip = {
        id: c.id,
        name: c.name,
        model: c.model,
        duration: r3(c.duration),
        playing: c.playing,
      }
      if (c.start !== 0) clip.start = r3(c.start)
      if (Math.abs(c.end - c.duration) > 1e-6) clip.end = r3(c.end)
      if (!c.loop) clip.loop = false
      if (c.speed !== 1) clip.speed = r3(c.speed)
      return clip
    })
  if (tracks.length)
    out.tracks = tracks.map((t) =>
      t.id === keys
        ? {
            id: t.id,
            property: t.property,
            keys: t.keys.map((k) => ({
              time: r3(k.time),
              value: roundValue(k.value),
              ease: k.ease,
            })),
          }
        : {
            id: t.id,
            property: t.property,
            keys: t.keys.length,
            from: r3(t.keys[0]!.time),
            to: r3(t.keys[t.keys.length - 1]!.time),
          },
    )
  return out
}

const subtreeIds = (nodes: SceneNode[], into = new Set<string>()): Set<string> => {
  for (const n of nodes) {
    into.add(n.id)
    subtreeIds(n.children, into)
  }
  return into
}

/** the scene for a model; throws `no node "<id>"` for an unknown `node` or `keys` */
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
  // each solid's world bounds, by id; the scene's extent is their union
  doc.root.updateMatrixWorld(true)
  const objects = new Map<string, Object3D>()
  doc.root.traverse((o) => {
    const id = dataOf(o)?.id
    if (id !== undefined && !objects.has(id)) objects.set(id, o)
  })
  const bounds = new Map<string, Box3>()
  const all3 = new Box3()
  const measure = (nodes: SceneNode[]) => {
    for (const n of nodes) {
      const object = objects.get(n.id)
      if (SOLID.has(n.kind) && object) {
        const box = new Box3().setFromObject(object)
        if (!box.isEmpty()) {
          bounds.set(n.id, box)
          all3.union(box)
        }
      }
      measure(n.children)
    }
  }
  measure(roots)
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
    // a model's are in `materials`, by slot
    if (n.material && n.kind === 'primitive') out.material = material(n.material)
    if (n.slots) out.slots = n.slots
    if (n.materials) out.materials = n.materials
    else if (n.kind === 'model' && objects.has(n.id))
      out.materials = modelMaterials(objects.get(n.id)!)
    const box = bounds.get(n.id)
    if (box) Object.assign(out, extentOf(box))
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
  const read: SceneRead = {
    scene: doc.scene,
    ...(all3.isEmpty() ? {} : { extent: extentOf(all3) }),
    nodes,
    triangles: tris,
    tree,
  }
  if (nodes > listed) {
    read.more = nodes - listed
    read.note = `${read.more} more node(s) not listed: read one group with node "<id>"`
  }
  if (options.keys !== undefined && !doc.node(options.keys))
    throw new Error(`no node "${options.keys}"`)
  const anim = animation(
    doc.describeAnimation(),
    options.node !== undefined ? subtreeIds(roots) : undefined,
    options.keys,
  )
  if (anim) read.animation = anim
  return read
}
