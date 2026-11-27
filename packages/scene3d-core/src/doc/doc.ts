// SPDX-License-Identifier: Apache-2.0
/**
 * The scene document (docs/spec/scene3d.md, The document): a three.js scene graph with our
 * data in `userData.gd`, changed only by operations, each batch one undo step.
 */
import {
  AmbientLight,
  Color,
  Euler,
  Group,
  MathUtils,
  Mesh,
  Quaternion,
  Scene,
  SRGBColorSpace,
  Texture,
  Vector3,
  type AnimationClip,
  type BufferGeometry,
  type Camera,
  type Light,
  type Material,
  type Object3D,
} from 'three'
import { AnimationState, bindToUuids, retarget, SCENE_CLIP } from '../anim/model'
import { keyable } from '../anim/tracks'
import type { AnimProperty, AnimationInfo } from '../anim/types'
import { disposeObject } from '../io/dispose'
import { loadModel, type LoadOptions } from '../io/load'
import { triangles } from '../io/stats'
import { openInto, saveDoc } from './file'
import { carryMaterials, COLOR, defaultMaterial, materialError, specOf, withSpec } from './material'
import {
  CAMERA_DEFAULTS,
  CAMERA_POSITION,
  LIGHT_POSITIONS,
  cameraProps,
  cameraType,
  cameraValues,
  cloneNode,
  dataOf,
  lightProps,
  lightValues,
  makeCamera,
  makeLight,
  nodeChildren,
  setCamera,
  setLight,
  slotsOf,
} from './nodes'
import { SHAPES, primitiveDefaults, primitiveError, primitiveGeometry } from './primitives'
import type {
  ApplyOptions,
  CameraProps,
  MaterialSpec,
  NodeData,
  NodeKind,
  NodeSpec,
  Recipe,
  RecipeBuilder,
  SceneChange,
  SceneNode,
  SceneOp,
  SceneSettings,
  Vec3,
} from './types'

export const LIMITS = { nodes: 10_000, triangles: 5_000_000, undo: 100 } as const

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

export interface SceneDocOptions {
  /** builds recipe nodes; by default `buildRecipe` of `./recipe`, loaded on first use */
  buildRecipe?: RecipeBuilder
  /** `open`: a renderer for the file's KTX2 textures (`./io`'s `loadModel`) */
  renderer?: LoadOptions['renderer']
  /** `open`: the scene's extras can be read, but the first Save must make a copy. */
  onNewerMinor?(version: { schema: number; minor: number }): void
}

interface Undo {
  undo(): void
  redo(): void
}
interface Step {
  id: number
  label?: string
  undos: Undo[]
  ids: string[]
  structure: boolean
  animation: boolean
}
interface Ran extends Undo {
  ids: string[]
  structure?: boolean
  animation?: boolean
  /** triangles and nodes the operation added (negative: removed) */
  triangles?: number
  nodes?: number
}

type Asset =
  | { kind: 'model'; object: Object3D; name: string; animations: AnimationClip[] }
  | { kind: 'picture'; texture: Texture }

const PICTURES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
}
export const MODEL_EXTENSIONS = ['glb', 'gltf', 'obj', 'stl']

const ID = /^[A-Za-z0-9_-]{1,32}$/
const extension = (name: string) => /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''
const round = (n: number) => {
  const r = Math.round(n * 1e6) / 1e6
  return r === 0 ? 0 : r
}
const vec = (v: { x: number; y: number; z: number }): Vec3 => [round(v.x), round(v.y), round(v.z)]
const isVec3 = (v: unknown): v is Vec3 =>
  Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n))
const fail = (reason: string): never => {
  throw new Error(reason)
}

const defaultBuilder: RecipeBuilder = async (recipe, values) => {
  const { buildRecipe } = await import('../recipe/build')
  return buildRecipe(recipe, values)
}

interface Placement {
  position: Vector3
  quaternion: Quaternion
  scale: Vector3
}
const placementOf = (o: Object3D): Placement => ({
  position: o.position.clone(),
  quaternion: o.quaternion.clone(),
  scale: o.scale.clone(),
})
const place = (o: Object3D, p: Placement) => {
  o.position.copy(p.position)
  o.quaternion.copy(p.quaternion)
  o.scale.copy(p.scale)
}

/** puts `object` under `parent` before the node that is now at `index` (or last) */
function insert(parent: Object3D, object: Object3D, index?: number) {
  if (object.parent !== parent) parent.add(object)
  if (index === undefined) return
  const list = parent.children
  list.splice(list.indexOf(object), 1)
  const before = nodeChildren(parent)[index]
  list.splice(before ? list.indexOf(before) : list.length, 0, object)
}

const countNodes = (object: Object3D) => {
  let n = 0
  object.traverse((o) => {
    if (dataOf(o)) n++
  })
  return n
}

export class SceneDoc {
  readonly root = new Scene()
  private readonly ambient = new AmbientLight(0xffffff, 0.4)
  private settings: SceneSettings = {
    background: null,
    ambient: 0.4,
    ambientColor: '#ffffff',
    activeCamera: null,
  }
  private readonly assets = new Map<string, Asset>()
  private readonly done: Step[] = []
  private readonly undone: Step[] = []
  private step = 0
  private saved = 0
  private nextStep = 1
  private queue: Promise<unknown> = Promise.resolve()
  private readonly listeners = new Set<(change: SceneChange) => void>()
  private readonly buildRecipe: RecipeBuilder
  private readonly anim = new AnimationState(this)

  private constructor(options: SceneDocOptions = {}) {
    this.buildRecipe = options.buildRecipe ?? defaultBuilder
    this.ambient.userData.gdAmbient = true
    this.root.add(this.ambient)
  }

  /** an empty scene with default settings */
  static create(options?: SceneDocOptions): SceneDoc {
    return new SceneDoc(options)
  }

  /** a document from a glb, gltf, obj or stl file */
  static async open(bytes: Uint8Array, name: string, options?: SceneDocOptions): Promise<SceneDoc> {
    const doc = new SceneDoc(options)
    await openInto(doc, bytes, name, doc.buildRecipe, options)
    return doc
  }

  /** a GLB with GladOffice extras */
  async save(): Promise<Uint8Array> {
    return saveDoc(this)
  }

  // ----- reading

  get scene(): Readonly<SceneSettings> {
    return { ...this.settings }
  }

  node(id: string): Object3D | undefined {
    let found: Object3D | undefined
    this.root.traverse((o) => {
      if (!found && dataOf(o)?.id === id) found = o
    })
    return found
  }

  describe(): SceneNode[] {
    return nodeChildren(this.root).map((o) => this.describeNode(o))
  }

  private describeNode(o: Object3D): SceneNode {
    const gd = dataOf(o)!
    const euler = new Euler().setFromQuaternion(o.quaternion, 'XYZ')
    const node: SceneNode = {
      id: gd.id,
      kind: gd.kind,
      name: o.name,
      visible: o.visible,
      position: vec(o.position),
      rotation: [euler.x, euler.y, euler.z].map((r) => round(MathUtils.radToDeg(r))) as Vec3,
      scale: vec(o.scale),
      children: [],
    }
    if (gd.kind === 'primitive') {
      node.shape = gd.shape
      node.params = { ...primitiveDefaults[gd.shape!], ...gd.params }
      node.material = specOf((o as Mesh).material as Material, (t) => this.assetOf(t))
    }
    if (gd.kind === 'recipe') {
      node.recipe = gd.recipe?.name
      node.params = { ...gd.params }
      node.slots = slotsOf(o)
      if (gd.materials) node.materials = structuredClone(gd.materials)
    }
    if (gd.kind === 'model') {
      node.slots = slotsOf(o)
      const clips = this.anim.clipsOf(gd.id)
      if (clips.length) node.clips = clips
    }
    if (gd.kind === 'light') node.light = lightProps(o as Light)
    if (gd.kind === 'camera') node.camera = cameraProps(o as Camera)
    if (gd.kind === 'group') node.children = nodeChildren(o).map((c) => this.describeNode(c))
    return node
  }

  /** the animation as plain JSON (clips, the scene clip's tracks and keys) */
  describeAnimation(): AnimationInfo {
    return this.anim.describe()
  }

  /** the properties of the node `id` that take keys (empty for no such node) */
  keyable(id: string): AnimProperty[] {
    const o = this.node(id)
    return o ? keyable(o) : []
  }

  /** @internal the animation's data, for `./anim`'s Player and saving */
  get animation(): AnimationState {
    return this.anim
  }

  /** the asset id of a picture, registering one the document did not add (from a file) */
  private assetOf(texture: Texture): string {
    const known = texture.userData.gdAsset as string | undefined
    if (known && this.assets.has(known)) return known
    const id = this.mintAsset()
    texture.userData.gdAsset = id
    this.assets.set(id, { kind: 'picture', texture })
    return id
  }

  private mintAsset() {
    let n = this.assets.size + 1
    while (this.assets.has(`a${n}`)) n++
    return `a${n}`
  }

  /**
   * reads a model (glb, gltf, obj, stl) or a picture (png, jpeg, webp, gif) for `add` or
   * `map`; `options.renderer` transcodes a model's KTX2 textures
   */
  async addAsset(bytes: Uint8Array, name: string, options: LoadOptions = {}): Promise<string> {
    const ext = extension(name)
    let asset: Asset
    if (PICTURES[ext]) {
      if (typeof createImageBitmap !== 'function') throw new Error('images need a browser')
      const blob = new Blob([bytes.slice()], { type: PICTURES[ext] })
      // flipped here and not by WebGL, which cannot flip a bitmap; glTF stores it so too
      const bitmap = await createImageBitmap(blob, { imageOrientation: 'flipY' })
      const texture = new Texture(bitmap)
      texture.flipY = false
      texture.colorSpace = SRGBColorSpace
      texture.name = name
      texture.needsUpdate = true
      asset = { kind: 'picture', texture }
    } else if (MODEL_EXTENSIONS.includes(ext)) {
      const { object, animations } = await loadModel(bytes, name, options)
      object.traverse((o) => {
        delete o.userData.gd
        delete o.userData.gladoffice
      })
      asset = {
        kind: 'model',
        object,
        name: name.replace(/\.[^.]+$/, ''),
        animations: bindToUuids(animations, object),
      }
    } else throw new Error('not a model or an image')
    const id = this.mintAsset()
    if (asset.kind === 'picture') asset.texture.userData.gdAsset = id
    this.assets.set(id, asset)
    return id
  }

  // ----- history

  get canUndo() {
    return this.done.length > 0
  }
  get canRedo() {
    return this.undone.length > 0
  }
  get dirty() {
    return this.step !== this.saved
  }
  markSaved() {
    this.saved = this.step
  }

  undo(): boolean {
    const step = this.done.pop()
    if (!step) return false
    for (const u of [...step.undos].reverse()) u.undo()
    this.undone.push(step)
    this.step = this.done.at(-1)?.id ?? 0
    this.emit(step)
    return true
  }

  redo(): boolean {
    const step = this.undone.pop()
    if (!step) return false
    for (const u of step.undos) u.redo()
    this.done.push(step)
    this.step = step.id
    this.emit(step)
    return true
  }

  onChange(listener: (change: SceneChange) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(step: Step) {
    const change: SceneChange = { ids: step.ids, structure: step.structure }
    if (step.animation) change.animation = true
    for (const listener of this.listeners) listener(change)
  }

  dispose() {
    this.listeners.clear()
    disposeObject(this.root)
    for (const asset of this.assets.values())
      if (asset.kind === 'model') disposeObject(asset.object)
      else asset.texture.dispose()
    this.assets.clear()
    this.done.length = 0
    this.undone.length = 0
  }

  // ----- operations

  /** runs `ops` as one undo step; a bad operation rejects the batch and changes nothing */
  apply(ops: SceneOp[], label?: string, options: ApplyOptions = {}): Promise<void> {
    const run = this.queue.then(() => this.applyNow(ops, label, options))
    this.queue = run.catch(() => undefined)
    return run
  }

  private async applyNow(ops: SceneOp[], label: string | undefined, options: ApplyOptions) {
    if (!Array.isArray(ops)) throw new SceneOpError(0, '', 'operations must be a list')
    const autoKey = options.autoKey
    if (autoKey !== undefined && (typeof autoKey !== 'number' || !Number.isFinite(autoKey)))
      throw new SceneOpError(0, '', 'autoKey must be the playhead time in seconds')
    const ran: Ran[] = []
    let tris = triangles(this.root)
    let nodes = countNodes(this.root)
    try {
      for (let i = 0; i < ops.length; i++) {
        const op = ops[i]!
        let r: Ran
        try {
          r = await this.run(op)
          if (autoKey !== undefined) {
            const keys = this.autoKeys(op, autoKey, r)
            if (keys) r = keys
          }
        } catch (error) {
          throw new SceneOpError(
            i,
            op?.op ?? '',
            error instanceof Error ? error.message : String(error),
          )
        }
        ran.push(r)
        tris += r.triangles ?? 0
        nodes += r.nodes ?? 0
        if (tris > LIMITS.triangles)
          throw new SceneOpError(
            i,
            op.op,
            `the document would have ${tris.toLocaleString('en')} triangles, over ${LIMITS.triangles.toLocaleString('en')}`,
          )
        if (nodes > LIMITS.nodes)
          throw new SceneOpError(
            i,
            op.op,
            `the document would have more than ${LIMITS.nodes.toLocaleString('en')} nodes`,
          )
      }
    } catch (error) {
      for (const r of ran.reverse()) r.undo()
      throw error
    }
    if (!ran.length) return
    const step: Step = {
      id: this.nextStep++,
      label,
      undos: ran,
      ids: [...new Set(ran.flatMap((r) => r.ids))],
      structure: ran.some((r) => r.structure),
      animation: ran.some((r) => r.animation),
    }
    this.done.push(step)
    if (this.done.length > LIMITS.undo) this.done.shift()
    this.undone.length = 0
    this.step = step.id
    this.emit(step)
  }

  /** the node `id`, or an error naming it */
  private need(id: unknown): Object3D {
    if (typeof id !== 'string') fail('id must be a node id')
    return this.node(id as string) ?? fail(`no node "${String(id)}"`)
  }

  /** `id` or the root, which must take children (the scene or a group) */
  private parentOf(id: unknown): Object3D {
    if (id === undefined || id === null) return this.root
    const parent = this.need(id)
    if (dataOf(parent)!.kind !== 'group') fail(`"${String(id)}" is not a group`)
    return parent
  }

  private ids(): Set<string> {
    const ids = new Set<string>()
    this.root.traverse((o) => {
      const id = dataOf(o)?.id
      if (id) ids.add(id)
    })
    return ids
  }

  /** @internal a new id: `wanted` when free, else the first free `n1`, `n2`, … */
  mintId(taken: Set<string> = this.ids(), wanted?: string): string {
    if (wanted !== undefined) {
      if (typeof wanted !== 'string' || !ID.test(wanted))
        fail('an id is 1 to 32 letters, digits, - or _')
      if (taken.has(wanted)) fail(`the id "${wanted}" is taken`)
      taken.add(wanted)
      return wanted
    }
    let n = taken.size + 1
    while (taken.has(`n${n}`)) n++
    taken.add(`n${n}`)
    return `n${n}`
  }

  private run(op: SceneOp): Promise<Ran> | Ran {
    if (!op || typeof op !== 'object') fail('an operation is an object with "op"')
    switch (op.op) {
      case 'add':
        return this.add(op)
      case 'remove':
        return this.remove(op.id)
      case 'duplicate':
        return this.duplicate(op.id, op.newId)
      case 'move':
        return this.move(op)
      case 'transform':
        return this.transform(op)
      case 'rename': {
        const o = this.need(op.id)
        if (typeof op.name !== 'string' || op.name.length > 200)
          fail('name must be text of up to 200 characters')
        return this.swap(
          o,
          () => o.name,
          (v) => (o.name = v),
          op.name,
        )
      }
      case 'visible': {
        const o = this.need(op.id)
        if (typeof op.visible !== 'boolean') fail('visible must be true or false')
        return this.swap(
          o,
          () => o.visible,
          (v) => (o.visible = v),
          op.visible,
        )
      }
      case 'set':
        return this.set(op.id, op.params)
      case 'material':
        return this.material(op.id, op.material, op.slot)
      case 'scene':
        return this.sceneOp(op)
      case 'key':
      case 'unkey':
      case 'retime':
      case 'clip':
      case 'clipRemove':
      case 'duration':
        return { ...this.anim.run(op), animation: true }
      case 'mesh':
      case 'boolean':
        return this.modelling(op)
      default:
        return fail(`unknown operation "${String((op as { op?: unknown }).op)}"`)
    }
  }

  /** `mesh` and `boolean` (Phase 2: modelling): their module loads on first use */
  private async modelling(op: Extract<SceneOp, { op: 'mesh' | 'boolean' }>): Promise<Ran> {
    const { booleanOp, meshOp } = await import('./mesh-node')
    const need = (id: unknown) => this.need(id)
    return op.op === 'mesh' ? meshOp(need, op) : booleanOp(need, op)
  }

  /** `ran` (the change `op` made) with the keys auto key sets at `time`, or null for none */
  private autoKeys(op: SceneOp, time: number, ran: Ran): Ran | null {
    const keys: [string, AnimProperty][] = []
    const o = 'id' in op && typeof op.id === 'string' ? this.node(op.id) : undefined
    const kind = o ? dataOf(o)!.kind : undefined
    const given = (fields: object | undefined, names: string[]) =>
      names.filter((n) => fields && (fields as Record<string, unknown>)[n] !== undefined)
    if (o && op.op === 'transform')
      for (const p of given(op, ['position', 'rotation', 'scale']))
        keys.push([op.id, p as AnimProperty])
    if (o && op.op === 'visible') keys.push([op.id, 'visible'])
    if (o && op.op === 'material' && kind === 'primitive')
      for (const p of given(op.material, ['color', 'opacity', 'emissiveIntensity']))
        keys.push([op.id, p as AnimProperty])
    if (o && op.op === 'set' && (kind === 'light' || kind === 'camera'))
      for (const p of given(op.params, ['color', 'intensity', 'fov']))
        if (keyable(o).includes(p as AnimProperty)) keys.push([op.id, p as AnimProperty])
    if (!keys.length) return null
    const changes: Undo[] = [ran]
    try {
      // a track that starts after 0 s gets the value from before the edit at 0 s, so the
      // first key animates from it (docs/spec/scene3d.md, Auto key)
      const starts = time > 0 ? keys.filter(([id, p]) => !this.anim.track(id, p)) : []
      if (starts.length) {
        ran.undo()
        try {
          for (const [id, property] of starts)
            changes.push(this.anim.run({ op: 'key', id, property, time: 0 }))
        } finally {
          ran.redo()
        }
      }
      for (const [id, property] of keys)
        changes.push(this.anim.run({ op: 'key', id, property, time }))
    } catch (error) {
      for (const c of changes.reverse()) c.undo()
      throw error
    }
    return {
      ...ran,
      ids: [...new Set([...ran.ids, ...keys.map(([id]) => id)])],
      animation: true,
      redo: () => changes.forEach((c) => c.redo()),
      undo: () => [...changes].reverse().forEach((c) => c.undo()),
    }
  }

  /** a property change of `o` from its present value to `value` */
  private swap<T>(o: Object3D, get: () => T, put: (v: T) => void, value: T): Ran {
    const before = get()
    const r: Ran = { ids: [dataOf(o)!.id], undo: () => put(before), redo: () => put(value) }
    r.redo()
    return r
  }

  private async add(op: Extract<SceneOp, { op: 'add' }>): Promise<Ran> {
    const parent = this.parentOf(op.parent)
    if (op.index !== undefined && (!Number.isInteger(op.index) || op.index < 0))
      fail('index must be a whole number of 0 or more')
    const id = this.mintId(this.ids(), op.id)
    const { object, clips } = await this.build(op.node)
    object.userData.gd = { ...object.userData.gd, id } as NodeData
    const entries = this.anim.entries(clips, id)
    const anim = this.anim.addEntries(entries)
    anim.undo()
    const r: Ran = {
      ids: [id],
      structure: true,
      animation: entries.length > 0,
      triangles: triangles(object),
      nodes: 1,
      redo: () => {
        insert(parent, object, op.index)
        anim.redo()
      },
      undo: () => {
        object.removeFromParent()
        anim.undo()
      },
    }
    r.redo()
    return r
  }

  /** a new node's object from `spec`, without its id, and a model's clips bound to it */
  private async build(spec: NodeSpec): Promise<{ object: Object3D; clips: AnimationClip[] }> {
    if (!spec || typeof spec !== 'object') fail('node must be an object with "kind"')
    const placement = { position: spec.position, rotation: spec.rotation, scale: spec.scale }
    for (const [key, v] of Object.entries(placement))
      if (v !== undefined && !isVec3(v)) fail(`node.${key} must be [x, y, z]`)
    if (spec.name !== undefined && typeof spec.name !== 'string') fail('node.name must be text')
    let object: Object3D
    let data: Omit<NodeData, 'id'>
    /** a light or a camera to turn towards the origin once it is placed */
    let aimed = false
    let clips: AnimationClip[] = []
    switch (spec.kind) {
      case 'group':
        object = new Group()
        object.name = 'Group'
        data = { kind: 'group' }
        break
      case 'primitive': {
        if (!SHAPES.includes(spec.shape)) fail(`node.shape must be one of ${SHAPES.join(', ')}`)
        const params = { ...(spec.params ?? {}) }
        const error = primitiveError(spec.shape, { ...primitiveDefaults[spec.shape], ...params })
        if (error) fail(error)
        let material = defaultMaterial()
        if (spec.material !== undefined) {
          const merror = materialError(spec.material, (a) => this.picture(a) !== undefined)
          if (merror) fail(merror)
          material = withSpec(material, spec.material, (a) => this.picture(a))
        }
        object = new Mesh(primitiveGeometry(spec.shape, params), material)
        object.name = spec.shape[0]!.toUpperCase() + spec.shape.slice(1)
        data = { kind: 'primitive', shape: spec.shape, params }
        break
      }
      case 'recipe': {
        const { recipe, params } = this.recipeValues(spec.recipe, spec.params ?? {}, {})
        object = new Group()
        object.add(await this.buildRecipe(recipe, params))
        object.name = recipe.name
        data = { kind: 'recipe', recipe, params }
        break
      }
      case 'model': {
        const asset = typeof spec.asset === 'string' ? this.assets.get(spec.asset) : undefined
        if (asset?.kind !== 'model') fail('node.asset must be the id of a model from addAsset')
        const model = asset as Extract<Asset, { kind: 'model' }>
        const copies = new Map<Object3D, Object3D>()
        object = cloneNode(model.object, copies)
        object.name = model.name
        const uuids = new Map([...copies].map(([a, b]) => [a.uuid, b.uuid]))
        clips = model.animations.map((clip) => retarget(clip, uuids))
        data = { kind: 'model' }
        break
      }
      case 'light': {
        const type = spec.light
        if (type !== 'directional' && type !== 'point' && type !== 'spot')
          fail('node.light must be directional, point or spot')
        const {
          kind: _k,
          light: _l,
          name: _n,
          position: _p,
          rotation: _r,
          scale: _s,
          ...rest
        } = spec
        const props = lightValues(rest)
        object = makeLight(type)
        setLight(object as Light, props)
        object.name = `${type[0]!.toUpperCase()}${type.slice(1)} light`
        if (!spec.position) object.position.fromArray(LIGHT_POSITIONS[type])
        aimed = !spec.rotation && type !== 'point'
        data = { kind: 'light' }
        break
      }
      case 'camera': {
        const { kind: _k, name: _n, position: _p, rotation: _r, scale: _s, ...rest } = spec
        const props = {
          camera: 'perspective',
          ...CAMERA_DEFAULTS,
          ...cameraValues(rest),
        } as CameraProps
        if (props.far <= props.near) fail('far must be more than near')
        object = makeCamera(props)
        object.name = 'Camera'
        if (!spec.position) object.position.fromArray(CAMERA_POSITION)
        aimed = !spec.rotation
        data = { kind: 'camera' }
        break
      }
      default:
        return fail(
          `node.kind must be one of group, primitive, recipe, model, light, camera (not "${String((spec as { kind?: unknown }).kind)}")`,
        )
    }
    if (spec.name !== undefined) object.name = spec.name
    if (spec.position) object.position.fromArray(spec.position)
    if (spec.rotation)
      object.rotation.set(...(spec.rotation.map((d) => MathUtils.degToRad(d)) as Vec3), 'XYZ')
    if (spec.scale) object.scale.fromArray(spec.scale)
    // a light or a camera without a rotation faces the origin from where it was put
    if (aimed) object.lookAt(0, 0, 0)
    object.userData.gd = data
    return { object, clips }
  }

  /** a recipe and its complete, checked values */
  private recipeValues(
    recipe: Recipe | undefined,
    values: Record<string, unknown>,
    current: Record<string, number>,
  ): { recipe: Recipe; params: Record<string, number> } {
    if (!recipe || typeof recipe !== 'object' || typeof recipe.name !== 'string')
      fail('recipe must be a recipe object with a name')
    const r = recipe as Recipe
    const defs = Array.isArray(r.params) ? r.params : []
    const params: Record<string, number> = {}
    for (const p of defs) params[p.id] = current[p.id] ?? p.value
    for (const [key, value] of Object.entries(values)) {
      const def = defs.find((p) => p.id === key)
      if (!def)
        fail(
          `the recipe has no parameter "${key}" (it has ${defs.map((p) => p.id).join(', ') || 'none'})`,
        )
      if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${key} must be a number`)
      const v = value as number
      if (v < def!.min || v > def!.max) fail(`${key} must be from ${def!.min} to ${def!.max}`)
      if (def!.integer && !Number.isInteger(v)) fail(`${key} must be a whole number`)
      params[key] = v
    }
    return { recipe: JSON.parse(JSON.stringify(r)) as Recipe, params }
  }

  private picture(id: string): Texture | undefined {
    const asset = this.assets.get(id)
    return asset?.kind === 'picture' ? asset.texture : undefined
  }

  private remove(id: string): Ran {
    const o = this.need(id)
    const parent = o.parent!
    const index = nodeChildren(parent).indexOf(o)
    let camera = null as string | null
    o.traverse((c) => {
      if (dataOf(c)?.id === this.settings.activeCamera) camera = this.settings.activeCamera
    })
    const r: Ran = {
      ids: [id],
      structure: true,
      triangles: -triangles(o),
      nodes: -countNodes(o),
      redo: () => {
        o.removeFromParent()
        if (camera) this.setScene({ activeCamera: null })
      },
      undo: () => {
        insert(parent, o, index)
        if (camera) this.setScene({ activeCamera: camera })
      },
    }
    r.redo()
    return r
  }

  private duplicate(id: string, newId?: string): Ran {
    const o = this.need(id)
    const parent = o.parent!
    const taken = this.ids()
    const copies = new Map<Object3D, Object3D>()
    const copy = cloneNode(o, copies)
    const top = this.mintId(taken, newId)
    const ids = new Map<string, string>()
    for (const [a, c] of copies) {
      const gd = dataOf(c)
      if (!gd) continue
      gd.id = c === copy ? top : this.mintId(taken)
      ids.set(dataOf(a)!.id, gd.id)
    }
    // a model's clips are copied with it
    const uuids = new Map([...copies].map(([a, c]) => [a.uuid, c.uuid]))
    const entries = this.anim.copiesFor(ids, uuids)
    const anim = this.anim.addEntries(entries)
    anim.undo()
    const r: Ran = {
      ids: [top],
      structure: true,
      animation: entries.length > 0,
      triangles: triangles(copy),
      nodes: countNodes(copy),
      redo: () => {
        insert(parent, copy, nodeChildren(parent).indexOf(o) + 1)
        anim.redo()
      },
      undo: () => {
        copy.removeFromParent()
        anim.undo()
      },
    }
    r.redo()
    return r
  }

  private move(op: Extract<SceneOp, { op: 'move' }>): Ran {
    const o = this.need(op.id)
    const parent = this.parentOf(op.parent)
    for (let p: Object3D | null = parent; p; p = p.parent)
      if (p === o) fail('a node cannot move into itself or its children')
    if (op.index !== undefined && (!Number.isInteger(op.index) || op.index < 0))
      fail('index must be a whole number of 0 or more')
    const from = o.parent!
    const fromIndex = nodeChildren(from).indexOf(o)
    const before = placementOf(o)
    let after: Placement | null = null
    const r: Ran = {
      ids: [op.id],
      structure: true,
      redo: () => {
        if (after) {
          insert(parent, o, op.index)
          place(o, after)
          return
        }
        if (parent !== from) {
          this.root.updateMatrixWorld(true)
          parent.attach(o)
        }
        insert(parent, o, op.index)
        after = placementOf(o)
      },
      undo: () => {
        insert(from, o, fromIndex)
        place(o, before)
      },
    }
    r.redo()
    return r
  }

  private transform(op: Extract<SceneOp, { op: 'transform' }>): Ran {
    const o = this.need(op.id)
    for (const key of ['position', 'rotation', 'scale'] as const)
      if (op[key] !== undefined && !isVec3(op[key])) fail(`${key} must be [x, y, z]`)
    const before = placementOf(o)
    const target = new Group()
    place(target, before)
    if (op.position) target.position.fromArray(op.position)
    if (op.rotation)
      target.rotation.set(...(op.rotation.map((d) => MathUtils.degToRad(d)) as Vec3), 'XYZ')
    if (op.scale) target.scale.fromArray(op.scale)
    const after = placementOf(target)
    const r: Ran = { ids: [op.id], undo: () => place(o, before), redo: () => place(o, after) }
    r.redo()
    return r
  }

  private async set(id: string, params: Record<string, number | string | boolean>): Promise<Ran> {
    const o = this.need(id)
    const gd = dataOf(o)!
    if (!params || typeof params !== 'object' || Array.isArray(params))
      fail('params must be an object')
    switch (gd.kind) {
      case 'primitive': {
        const shape = gd.shape!
        const next = { ...gd.params } as Record<string, number>
        for (const [key, value] of Object.entries(params)) next[key] = value as number
        const error = primitiveError(shape, { ...primitiveDefaults[shape], ...next })
        if (error) fail(error)
        const mesh = o as Mesh
        const old = { geometry: mesh.geometry, params: gd.params }
        const geometry = primitiveGeometry(shape, next)
        const put = (g: BufferGeometry, p: Record<string, number> | undefined) => {
          mesh.geometry = g
          gd.params = p
        }
        const r: Ran = {
          ids: [id],
          triangles: triangles(new Mesh(geometry)) - triangles(o),
          redo: () => put(geometry, next),
          undo: () => put(old.geometry, old.params),
        }
        r.redo()
        return r
      }
      case 'recipe': {
        const { recipe, params: next } = this.recipeValues(gd.recipe, params, gd.params ?? {})
        const built = await this.buildRecipe(recipe, next)
        carryMaterials(o.children, built, Object.keys(gd.materials ?? {}))
        const old = { children: [...o.children], params: gd.params }
        const put = (children: Object3D[], p: Record<string, number> | undefined) => {
          o.clear()
          for (const c of children) o.add(c)
          gd.params = p
        }
        const r: Ran = {
          ids: [id],
          triangles: triangles(built) - triangles(o),
          redo: () => put([built], next),
          undo: () => put(old.children, old.params),
        }
        r.redo()
        return r
      }
      case 'light': {
        const light = o as Light
        const next = lightValues(params)
        const before = lightProps(light)
        return this.swap(
          o,
          () => before,
          (v) => setLight(light, v),
          { ...before, ...next },
        )
      }
      case 'camera':
        return this.setCameraProps(o as Camera, params)
      default:
        return fail(`a ${gd.kind} node has no parameters`)
    }
  }

  private setCameraProps(camera: Camera, params: Record<string, unknown>): Ran {
    const id = dataOf(camera)!.id
    const before = cameraProps(camera)
    const next = { ...before, ...cameraValues(params) }
    if (next.far <= next.near) fail('far must be more than near')
    if (next.camera === cameraType(camera))
      return this.swap(
        camera,
        () => before,
        (v) => setCamera(camera, v),
        next,
      )
    // another kind of camera: a new object in the same place, with the same id
    const other = makeCamera(next)
    other.name = camera.name
    other.visible = camera.visible
    other.userData = JSON.parse(JSON.stringify(camera.userData)) as Record<string, unknown>
    place(other, placementOf(camera))
    const parent = camera.parent!
    const index = nodeChildren(parent).indexOf(camera)
    const put = (from: Camera, to: Camera) => {
      for (const child of [...from.children]) to.add(child)
      from.removeFromParent()
      insert(parent, to, index)
    }
    const r: Ran = {
      ids: [id],
      structure: true,
      redo: () => put(camera, other),
      undo: () => put(other, camera),
    }
    r.redo()
    return r
  }

  private material(id: string, spec: MaterialSpec, slot?: string): Ran {
    const o = this.need(id)
    const kind = dataOf(o)!.kind
    if (kind !== 'primitive' && kind !== 'model' && kind !== 'recipe')
      fail(`a ${kind} node has no material`)
    const error = materialError(spec, (a) => this.picture(a) !== undefined)
    if (error) fail(error)
    if (slot !== undefined && typeof slot !== 'string') fail('slot must be a material name')
    const made = new Map<Material, Material>()
    const changes: { mesh: Mesh; before: Mesh['material']; after: Mesh['material'] }[] = []
    const convert = (m: Material) => {
      if (slot !== undefined && m.name !== slot) return m
      let c = made.get(m)
      if (!c) made.set(m, (c = withSpec(m, spec, (a) => this.picture(a))))
      return c
    }
    o.traverse((node) => {
      const mesh = node as Mesh
      if (!mesh.isMesh) return
      const before = mesh.material
      const after = Array.isArray(before) ? before.map(convert) : convert(before)
      changes.push({ mesh, before, after })
    })
    if (!made.size)
      fail(
        slot === undefined
          ? 'the node has no material'
          : `no material named "${slot}" (the node has ${slotsOf(o).join(', ')})`,
      )
    // a recipe keeps the override beside its recipe, so a rebuild keeps it (Material overrides)
    const gd = dataOf(o)!
    const overrides = { before: gd.materials, after: gd.materials }
    if (kind === 'recipe') {
      const after = { ...gd.materials }
      for (const m of made.keys()) after[m.name] = { ...after[m.name], ...spec }
      overrides.after = after
    }
    const r: Ran = {
      ids: [id],
      redo: () => {
        changes.forEach((c) => (c.mesh.material = c.after))
        gd.materials = overrides.after
      },
      undo: () => {
        changes.forEach((c) => (c.mesh.material = c.before))
        gd.materials = overrides.before
      },
    }
    r.redo()
    return r
  }

  private sceneOp(op: Extract<SceneOp, { op: 'scene' }>): Ran {
    const next: Partial<SceneSettings> = {}
    for (const [key, value] of Object.entries(op)) {
      if (key === 'op' || value === undefined) continue
      switch (key) {
        case 'background':
          if (value !== null && (typeof value !== 'string' || !COLOR.test(value)))
            fail('background must be #rrggbb or null')
          next.background = value as string | null
          break
        case 'ambientColor':
          if (typeof value !== 'string' || !COLOR.test(value)) fail('ambientColor must be #rrggbb')
          next.ambientColor = value as string
          break
        case 'ambient':
          if (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
            fail('ambient must be a number of 0 or more')
          next.ambient = value as number
          break
        case 'activeCamera':
          if (value !== null && dataOf(this.need(value))!.kind !== 'camera')
            fail(`"${String(value)}" is not a camera`)
          next.activeCamera = value as string | null
          break
        default:
          fail(`the scene has no setting "${key}"`)
      }
    }
    const before = { ...this.settings }
    const r: Ran = { ids: [], undo: () => this.setScene(before), redo: () => this.setScene(next) }
    r.redo()
    return r
  }

  /** @internal applies scene settings to the scene graph (opening a file); edits use `scene` */
  setScene(settings: Partial<SceneSettings>) {
    this.settings = { ...this.settings, ...settings }
    const s = this.settings
    this.root.background = s.background ? new Color(s.background) : null
    this.ambient.intensity = s.ambient
    this.ambient.color.set(s.ambientColor)
  }

  /** the ambient light, which is not a node: the file keeps it as a scene setting */
  get ambientLight(): AmbientLight {
    return this.ambient
  }
}

export type { NodeKind }
