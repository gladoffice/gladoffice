// SPDX-License-Identifier: Apache-2.0
/**
 * A small in-memory stand-in for `SceneDoc` and `SceneView` (docs/spec/scene3d.md): the
 * operations change a plain tree, each `apply` is one undo step (whole snapshots), and every
 * batch is logged so tests can see what the editor sent.
 */
import type {
  Recipe,
  SceneDocLike,
  SceneNode,
  SceneOp,
  SceneSettings,
  SceneViewLike,
  Vec3,
  ViewOptions,
  GizmoMode,
} from '../src/core'

type StoredNode = SceneNode & { fullRecipe?: Recipe }
interface State {
  tree: StoredNode[]
  settings: SceneSettings
}

export const DEFAULTS: Record<string, Record<string, number>> = {
  box: { width: 1, height: 1, depth: 1 },
  sphere: { radius: 0.5, segments: 32 },
  cylinder: { radius: 0.5, height: 1, segments: 32 },
  cone: { radius: 0.5, height: 1, segments: 32 },
  torus: { radius: 0.4, tube: 0.1, segments: 32 },
  plane: { width: 1, depth: 1 },
  capsule: { radius: 0.25, height: 1, segments: 16 },
}

export const TABLE: Recipe = {
  name: 'Table',
  params: [
    { id: 'width', label: 'Width', value: 1.2, min: 0.4, max: 3, step: 0.05 },
    { id: 'depth', label: 'Depth', value: 0.7, min: 0.3, max: 2, step: 0.05 },
    { id: 'height', label: 'Height', value: 0.72, min: 0.3, max: 1.2, step: 0.01 },
  ],
  parts: [],
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

export function node(
  id: string,
  kind: SceneNode['kind'],
  extra: Partial<SceneNode> = {},
): SceneNode {
  return {
    id,
    kind,
    name: id,
    visible: true,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    children: [],
    ...extra,
  }
}

export class FakeDoc implements SceneDocLike {
  readonly root = { isScene: true }
  state: State
  /** every batch applied, with its label */
  readonly log: { ops: SceneOp[]; label?: string }[] = []
  /** how many times each recipe node was built */
  readonly builds = new Map<string, number>()
  private past: State[] = []
  private future: State[] = []
  private savedAt: State | null
  private listeners = new Set<(change: { ids: string[]; structure: boolean }) => void>()
  private assets = new Map<string, string>()
  disposed = false

  constructor(tree: SceneNode[] = []) {
    this.state = {
      tree,
      settings: {
        background: '#202020',
        ambient: 0.3,
        ambientColor: '#ffffff',
        activeCamera: null,
      },
    }
    this.savedAt = clone(this.state)
  }

  static async open(bytes: Uint8Array, name: string): Promise<FakeDoc> {
    if (/\.glb$/i.test(name)) {
      const doc = new FakeDoc()
      doc.state = JSON.parse(new TextDecoder().decode(bytes)) as State
      doc.savedAt = clone(doc.state)
      return doc
    }
    return new FakeDoc([node('m1', 'model', { name: name.replace(/\.[^.]+$/, '') })])
  }

  get canUndo() {
    return this.past.length > 0
  }
  get canRedo() {
    return this.future.length > 0
  }
  get dirty() {
    return JSON.stringify(this.state) !== JSON.stringify(this.savedAt)
  }
  /** the number of undo steps */
  get steps() {
    return this.past.length
  }
  /** every step id read, with the scene it named then */
  private readonly stepsRead = new Map<number, State>()
  get stepId() {
    const { size } = this.stepsRead
    if (JSON.stringify(this.stepsRead.get(size)) === JSON.stringify(this.state)) return size
    this.stepsRead.set(size + 1, clone(this.state))
    return size + 1
  }
  markSaved(step?: number) {
    this.savedAt = clone(step === undefined ? this.state : this.stepsRead.get(step)!)
  }
  async settled() {}
  async save() {
    return new TextEncoder().encode(JSON.stringify(this.state))
  }
  /** like `SceneDoc.describe()`: a recipe node names its recipe */
  describe() {
    const plain = (list: StoredNode[]): SceneNode[] =>
      list.map(({ fullRecipe, ...n }) => ({
        ...clone(n),
        ...(fullRecipe ? { recipe: fullRecipe.name } : {}),
        children: plain(n.children as StoredNode[]),
      }))
    return plain(this.state.tree)
  }
  get scene() {
    return { ...this.state.settings }
  }

  private find(
    id: string,
    list = this.state.tree,
  ): { node: SceneNode; list: SceneNode[] } | undefined {
    for (const n of list) {
      if (n.id === id) return { node: n, list }
      const inner = this.find(id, n.children)
      if (inner) return inner
    }
    return undefined
  }

  /** a stand-in for the three.js object: transform setters write into the tree */
  node(id: string) {
    const found = this.find(id)
    if (!found) return undefined
    const n = found.node
    const deg = 180 / Math.PI
    return {
      position: { set: (x: number, y: number, z: number) => (n.position = [x, y, z]) },
      rotation: {
        set: (x: number, y: number, z: number) => (n.rotation = [x * deg, y * deg, z * deg]),
      },
      scale: { set: (x: number, y: number, z: number) => (n.scale = [x, y, z]) },
      updateMatrixWorld() {},
      userData: { gd: { recipe: (n as StoredNode).fullRecipe } },
    }
  }

  async addAsset(_bytes: Uint8Array, name: string) {
    const id = `asset${this.assets.size + 1}`
    this.assets.set(id, name)
    return id
  }

  onChange(listener: (change: { ids: string[]; structure: boolean }) => void) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit() {
    for (const listener of this.listeners) listener({ ids: [], structure: true })
  }

  /** no animation in the stand-in: the timeline tests use a real `SceneDoc` */
  describeAnimation() {
    return { duration: 5, fps: 30, clips: [], tracks: [] }
  }
  keyable() {
    return []
  }

  async apply(ops: SceneOp[], label?: string) {
    const before = clone(this.state)
    try {
      ops.forEach((op, i) => this.run(op, i))
    } catch (error) {
      this.state = before
      throw error
    }
    this.log.push({ ops: clone(ops), label })
    this.past.push(before)
    this.future = []
    this.emit()
  }

  private run(op: SceneOp, index: number) {
    const get = (id: string) => {
      const found = this.find(id)
      if (!found) throw new Error(`operation ${index}: no node ${id}`)
      return found
    }
    switch (op.op) {
      case 'add': {
        const { node: spec, parent, index: at, id } = op
        const n = node(id ?? `n${Math.random().toString(36).slice(2, 7)}`, spec.kind, {
          name: spec.name ?? spec.kind,
          ...(spec.position ? { position: spec.position } : {}),
        })
        if (spec.kind === 'primitive') {
          n.shape = spec.shape
          n.params = { ...DEFAULTS[spec.shape], ...spec.params }
          n.material = {
            color: '#cccccc',
            metalness: 0,
            roughness: 0.5,
            opacity: 1,
            ...spec.material,
          }
        } else if (spec.kind === 'recipe') {
          ;(n as StoredNode).fullRecipe = spec.recipe
          n.params = Object.fromEntries((spec.recipe.params ?? []).map((p) => [p.id, p.value]))
          this.builds.set(n.id, 1)
        } else if (spec.kind === 'light') {
          n.light = {
            light: spec.light,
            color: spec.color ?? '#ffffff',
            intensity: spec.intensity ?? 1,
            range: 0,
            angle: 30,
            penumbra: 0,
            castShadow: false,
          }
        } else if (spec.kind === 'camera') {
          n.camera = { camera: spec.camera, fov: 50, size: 5, near: 0.1, far: 100 }
        }
        const list = parent ? get(parent).node.children : this.state.tree
        list.splice(at ?? list.length, 0, n)
        return
      }
      case 'remove': {
        const { node: n, list } = get(op.id)
        list.splice(list.indexOf(n), 1)
        return
      }
      case 'duplicate': {
        const { node: n, list } = get(op.id)
        const copy = clone(n)
        copy.id = op.newId ?? `${n.id}c`
        list.splice(list.indexOf(n) + 1, 0, copy)
        return
      }
      case 'move': {
        const { node: n, list } = get(op.id)
        list.splice(list.indexOf(n), 1)
        const target = op.parent ? get(op.parent).node.children : this.state.tree
        target.splice(op.index ?? target.length, 0, n)
        return
      }
      case 'transform': {
        const n = get(op.id).node
        if (op.position) n.position = [...op.position] as Vec3
        if (op.rotation) n.rotation = [...op.rotation] as Vec3
        if (op.scale) n.scale = [...op.scale] as Vec3
        return
      }
      case 'rename':
        get(op.id).node.name = op.name
        return
      case 'visible':
        get(op.id).node.visible = op.visible
        return
      case 'set': {
        const n = get(op.id).node
        if (n.light) Object.assign(n.light, op.params)
        else if (n.camera) Object.assign(n.camera, op.params)
        else n.params = { ...n.params, ...(op.params as Record<string, number>) }
        if (n.kind === 'recipe') this.builds.set(n.id, (this.builds.get(n.id) ?? 0) + 1)
        return
      }
      case 'material': {
        const n = get(op.id).node
        n.material = { ...n.material, ...op.material }
        return
      }
      case 'scene': {
        const { op: _, ...settings } = op
        Object.assign(this.state.settings, settings)
        return
      }
    }
  }

  undo() {
    const previous = this.past.pop()
    if (!previous) return false
    this.future.push(this.state)
    this.state = previous
    this.emit()
    return true
  }

  redo() {
    const next = this.future.pop()
    if (!next) return false
    this.past.push(this.state)
    this.state = next
    this.emit()
    return true
  }

  dispose() {
    this.disposed = true
  }
}

/** a view without WebGL: it records what the editor asks of it */
export class FakeView implements SceneViewLike {
  static last: FakeView | undefined
  readonly canvas = document.createElement('canvas')
  lights: 'rig' | 'scene' = 'rig'
  mode: GizmoMode | null = null
  selected: string[] = []
  camera: unknown = null
  grid = true
  snapping: [number | null, number | null] = [null, null]
  refreshes = 0
  /** what `pick` answers next */
  nextPick: string | null = null

  constructor(readonly options: ViewOptions) {
    FakeView.last = this
  }
  attach(host: HTMLElement) {
    host.append(this.canvas)
  }
  pick() {
    return this.nextPick
  }
  select(ids: readonly string[]) {
    this.selected = [...ids]
  }
  async gizmo(mode: GizmoMode | null) {
    this.mode = mode
  }
  setCamera(camera: unknown) {
    this.camera = camera
  }
  setLights(mode: 'rig' | 'scene') {
    this.lights = mode
  }
  setGrid(on: boolean) {
    this.grid = on
  }
  shading = 'solid'
  setShading(shading: string) {
    this.shading = shading
  }
  setView() {}
  /** what `beside` answers next: how far right the new object goes */
  nextBeside: number | null = null
  beside() {
    return this.nextBeside
  }
  /** what each frame() call framed */
  framed: string[][] = []
  frame(ids: readonly string[]) {
    this.framed.push([...ids])
  }
  snap(move: number | null, rotate: number | null) {
    this.snapping = [move, rotate]
  }
  refresh() {
    this.refreshes++
  }
  render() {}
  focus() {}
  groundCenter(): [number, number, number] {
    return [0, 0, 0]
  }
  dispose() {
    this.canvas.remove()
  }
}
