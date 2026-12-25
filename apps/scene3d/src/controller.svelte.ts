// SPDX-License-Identifier: Apache-2.0
/**
 * The 3D editor's state (docs/spec/scene3d.md, The editor): the selection, the tool,
 * snapping, shading and the panels. Every edit is one `doc.apply(ops, label)`; edits run
 * one after another. A drag (a slider, a number field) is one undo step: each value it
 * passes replaces the step the drag made before (`live`), and the release keeps the last
 * one (`endLive`). A gizmo drag moves the node live in the view, which puts it back on
 * release, and becomes one `transform` operation.
 */
import type { Component } from 'svelte'
import type { Params } from '@gladoffice/i18n'
import type { OfficeFile } from '@gladoffice/platform'
import {
  lookThrough,
  recipeOf,
  type ApplyOptions,
  type CameraType,
  type GizmoMode,
  type LightType,
  type MaterialSpec,
  type NodeSpec,
  type PrimitiveShape,
  type Recipe,
  type SceneDocLike,
  type SceneNode,
  type SceneOp,
  type SceneSettings,
  type SceneViewLike,
  type Shading,
  type Transform,
  type Vec3,
  type ViewDirection,
} from './core'
import type { EditSession } from './editmode/session.svelte'
import { en, text, uiLang, type Key, type Strings } from './i18n'

export type Tool = 'select' | 'move' | 'rotate' | 'scale'
const GIZMO: Record<Tool, GizmoMode | null> = {
  select: null,
  move: 'move',
  rotate: 'rotate',
  scale: 'scale',
}
/** the snap steps: metres and degrees (scene3d.md, Toolbar) */
export const SNAP = { move: 0.1, rotate: 15 }

/** the smallest scale a field or the gizmo sets: at 0 an object vanishes (scene3d.md, Properties) */
export const MIN_SCALE = 0.001

/**
 * What the controller reads of `SceneView` beyond `SceneViewLike`: the camera it draws
 * from and the scene's background. A view without them (the tests' fake) does without.
 */
interface ViewExtras {
  currentCamera?(): unknown
  setBackground?(color: string | null): void
}

const atLeastMinScale = (scale: Vec3): Vec3 => scale.map((v) => Math.max(MIN_SCALE, v)) as Vec3
/** six decimals, as a nudge keeps them */
const round6 = (v: number) => Math.round(v * 1e6) / 1e6

/** the model files the editor opens and adds (scene3d.md, Kind, files and the shell) */
export const MODEL_ACCEPT = '.glb,.gltf,.obj,.stl'

/** where a dragged outliner row lands, relative to the row it is dropped on */
export type DropPlace = 'before' | 'after' | 'inside'

export interface ModelFile {
  bytes: Uint8Array
  name: string
}

/** the timeline's handle (`./timeline`, loaded on first open: a type only here) */
export type TimelineHandle = import('./timeline').TimelineHandle

const baseName = (name: string) => name.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '')

export class SceneController {
  readonly doc: SceneDocLike
  view = $state.raw<SceneViewLike | null>(null)
  tree = $state.raw<SceneNode[]>([])
  settings = $state.raw<SceneSettings>({
    background: null,
    ambient: 0,
    ambientColor: '#ffffff',
    activeCamera: null,
  })
  selection = $state.raw<string[]>([])
  tool = $state<Tool>('select')
  snapping = $state(false)
  shading = $state<Shading>('solid')
  grid = $state(true)
  /** the camera node the view looks through, or null for the orbit camera */
  lookingThrough = $state<string | null>(null)
  /** the narrow layout's drawers (scene3d.md, The editor: under 900 px) */
  drawer = $state<'outliner' | 'properties' | null>(null)
  /** the outliner row being renamed */
  renaming = $state<string | null>(null)
  message = $state('')
  /** recipe rebuilds under way */
  building = $state(0)
  strings = $state.raw<Strings>(en)
  lang = $state('en')
  /** the document's name without its extension (pictures are named after it) */
  title = 'Untitled'
  /** edit mode and its overlay UI (editmode/, imported when first entered; scene3d.md, Phase 2: modelling) */
  editMode = $state.raw<EditSession | null>(null)
  editModeUi = $state.raw<Component<{ session: EditSession }> | null>(null)
  /** the shell's export (`EditorContext.exportFile`) */
  exportFile: (file: OfficeFile) => Promise<boolean> = async () => false
  /** a video export runs, or ended (`EditorContext.onBusy`) */
  onBusy: (running: boolean) => void = () => {}

  /* ---------- the timeline (scene3d.md, Phase 2: animation › Timeline) ---------- */
  /** the panel under the viewport is shown */
  timelineOpen = $state(false)
  /** the mounted timeline, once it was first opened (TimelinePanel.svelte mounts it) */
  timeline = $state.raw<TimelineHandle | null>(null)
  private poseTimer: ReturnType<typeof setTimeout> | undefined
  /** the scene has keys or model clips: Export video has something to show */
  animated = $state(false)

  /**
   * every node by id, with its parent; a new map on each refresh, so what reads a node
   * (the properties panel) follows the document's edits, undo included
   */
  private nodes = $state.raw(new Map<string, { node: SceneNode; parent: SceneNode | null }>())
  private chain: Promise<void> = Promise.resolve()
  private liveKey: string | null = null
  private liveStep = 0
  private pendingLive: { key: string; ops: SceneOp[]; label: string } | null = null
  private readonly stop: () => void

  constructor(
    doc: SceneDocLike,
    private readonly onState: () => void = () => {},
  ) {
    this.doc = doc
    this.stop = doc.onChange(() => this.refresh())
    this.refresh()
  }

  t = (key: Key, params?: Params): string => text(this.strings, uiLang(this.lang), key, params)

  /* ---------- reading ---------- */

  /** the tree and settings again from the document, after any change */
  refresh() {
    this.tree = this.doc.describe()
    this.settings = this.doc.scene
    const animation = this.doc.describeAnimation()
    this.animated = animation.tracks.length > 0 || animation.clips.some((clip) => !clip.scene)
    const nodes = new Map<string, { node: SceneNode; parent: SceneNode | null }>()
    const walk = (list: SceneNode[], parent: SceneNode | null) => {
      for (const node of list) {
        nodes.set(node.id, { node, parent })
        walk(node.children, node)
      }
    }
    walk(this.tree, null)
    this.nodes = nodes
    const kept = this.selection.filter((id) => this.nodes.has(id))
    if (kept.length !== this.selection.length) this.selection = kept
    if (this.lookingThrough && !this.nodes.has(this.lookingThrough)) this.lookThrough(null)
    this.syncView()
    this.editMode?.refresh()
    this.onState()
  }

  find(id: string): SceneNode | undefined {
    return this.nodes.get(id)?.node
  }

  parentOf(id: string): SceneNode | null {
    return this.nodes.get(id)?.parent ?? null
  }

  get selected(): SceneNode | undefined {
    return this.selection.length === 1 ? this.find(this.selection[0]!) : undefined
  }

  /** the full recipe of a recipe node, for its sliders */
  recipe(id: string): Recipe | undefined {
    return recipeOf(this.doc, id)
  }

  get hasLight(): boolean {
    return [...this.nodes.values()].some(({ node }) => node.kind === 'light')
  }

  /** the selected nodes without those inside another selected node */
  private topSelected(): string[] {
    const chosen = new Set(this.selection)
    return this.selection.filter((id) => {
      for (let p = this.parentOf(id); p; p = this.parentOf(p.id)) if (chosen.has(p.id)) return false
      return true
    })
  }

  /** a short id no node has */
  mintId(taken: Set<string> = new Set()): string {
    for (;;) {
      const id = Math.random().toString(36).slice(2, 8)
      if (id.length === 6 && !this.nodes.has(id) && !taken.has(id)) return id
    }
  }

  /* ---------- the view ---------- */

  attachView(view: SceneViewLike | null) {
    this.view = view
    if (!view) return
    this.setTool(this.tool)
    view.setGrid(this.grid)
    view.setShading(this.shading)
    this.syncView()
  }

  private syncView() {
    const view = this.view
    if (!view) return
    view.refresh()
    // the neutral rig until the scene has a light of its own (scene3d.md, The view)
    view.setLights(this.hasLight ? 'scene' : 'rig')
    ;(view as ViewExtras).setBackground?.(this.settings.background)
    view.select(this.selection)
  }

  /** the gizmo's steps follow Snapping (the gizmo loads with its first mode) */
  private applySnap() {
    this.view?.snap(this.snapping ? SNAP.move : null, this.snapping ? SNAP.rotate : null)
  }

  select(ids: string[]) {
    this.selection = ids.filter((id) => this.nodes.has(id))
    this.view?.select(this.selection)
    this.view?.render()
  }

  /** a click in the viewport or the outliner: Shift adds or removes */
  click(id: string | null, add = false) {
    if (!id) return this.select(add ? this.selection : [])
    if (!add) return this.select([id])
    this.select(
      this.selection.includes(id)
        ? this.selection.filter((other) => other !== id)
        : [...this.selection, id],
    )
  }

  setTool(tool: Tool) {
    this.tool = tool
    const view = this.view
    void Promise.resolve(view?.gizmo(GIZMO[tool])).then(() => {
      if (view === this.view) this.applySnap()
    })
  }

  toggleSnapping() {
    this.snapping = !this.snapping
    this.applySnap()
  }

  setShading(shading: Shading) {
    this.shading = shading
    this.view?.setShading(shading)
  }

  toggleGrid() {
    this.grid = !this.grid
    this.view?.setGrid(this.grid)
  }

  viewFrom(direction: ViewDirection | 'camera') {
    if (direction === 'camera') {
      const camera =
        this.settings.activeCamera ??
        [...this.nodes.values()].find(({ node }) => node.kind === 'camera')?.node.id
      if (camera) this.lookThrough(camera)
      else this.message = this.t('noCamera')
      return
    }
    this.lookThrough(null)
    this.view?.setView(direction)
  }

  frameSelection() {
    this.lookThrough(null)
    this.view?.frame(this.selection)
  }

  lookThrough(id: string | null) {
    this.lookingThrough = id
    if (this.view) lookThrough(this.view, id ? this.doc.node(id) : null)
  }

  /** what Render image draws: the scene from its render camera, or from the current view */
  renderSource() {
    const { background, ambient, ambientColor, activeCamera } = this.settings
    const camera = activeCamera
      ? this.doc.node(activeCamera)
      : ((this.view as (SceneViewLike & ViewExtras) | null)?.currentCamera?.() ?? null)
    return {
      root: this.doc.root as never,
      camera: camera as never,
      ...(background ? { background } : {}),
      ambient,
      ambientColor,
    }
  }

  exportPicture(bytes: Uint8Array, mimeType: string, extension: string) {
    return this.exportFile({
      id: crypto.randomUUID(),
      name: `${this.title}.${extension}`,
      bytes,
      mimeType,
      lastModified: Date.now(),
    })
  }

  /**
   * A gizmo drag (SceneView `onTransform`): the view moves the node live and puts it back
   * on release, so the one `transform` operation records the start for Undo. The gizmo is
   * on the first selected object; the others take the same change (moved by the same
   * offset, turned by the same angles, scaled by the same factors) in the same step.
   */
  onTransform = (id: string, transform: Transform, done: boolean) => {
    if (!done) return
    const end = { ...transform, scale: atLeastMinScale(transform.scale) }
    const first = this.find(id)
    const ids = this.topSelected()
    const others = first && ids.includes(id) ? ids.filter((other) => other !== id) : []
    const ops: SceneOp[] = [{ op: 'transform', id, ...end }]
    for (const other of others) {
      const node = this.find(other)
      if (!node) continue
      const by = (part: 'position' | 'rotation', i: number) =>
        round6(node[part][i]! + end[part][i]! - first![part][i]!)
      const factor = (i: number) => (first!.scale[i] ? end.scale[i]! / first!.scale[i]! : 1)
      ops.push({
        op: 'transform',
        id: other,
        position: [by('position', 0), by('position', 1), by('position', 2)],
        rotation: [by('rotation', 0), by('rotation', 1), by('rotation', 2)],
        scale: atLeastMinScale(node.scale.map((v, i) => round6(v * factor(i))) as Vec3),
      })
    }
    void this.edit(ops, this.t('opTransform'))
  }

  toggleTimeline() {
    this.timelineOpen = !this.timelineOpen
  }

  /** Auto key: every edit's options while the open timeline has it on (`{ autoKey: time }`) */
  applyOptions(): ApplyOptions {
    return this.timelineOpen ? (this.timeline?.state.applyOptions() ?? {}) : {}
  }

  /**
   * The timeline posed the scene (scrub, play, a frame step): the view draws it now; the
   * panels read the posed values a moment later, not on every frame of playing.
   */
  posed() {
    this.view?.refresh()
    clearTimeout(this.poseTimer)
    this.poseTimer = setTimeout(() => this.refresh(), 100)
  }

  /* ---------- editing ---------- */

  /** run `task` after every edit before it; an error shows in the toolbar */
  private run(task: () => void | Promise<void>): Promise<void> {
    this.chain = this.chain.then(task).catch((error: unknown) => {
      this.message = error instanceof Error ? error.message : String(error)
    })
    return this.chain
  }

  /** every queued edit has run */
  idle(): Promise<void> {
    return this.chain
  }

  /** a file is being written: edit mode keeps its preview off the object */
  writing = false
  /**
   * `write` with the committed meshes, never edit mode's preview (the writer reads the live
   * scene), one opened meanwhile included; the preview comes back after (shell.md, Save state)
   */
  async committed<T>(write: () => Promise<T>): Promise<T> {
    this.writing = true
    this.editMode?.place()
    try {
      return await write()
    } finally {
      this.writing = false
      this.editMode?.place()
    }
  }

  /** `task` after every queued edit, and before any edit asked while it runs (a save's capture) */
  alone<T>(task: () => Promise<T>): Promise<T> {
    const result = this.chain.then(task)
    this.chain = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }

  /** one undo step */
  edit(ops: SceneOp[], label: string): Promise<void> {
    this.message = ''
    return this.run(async () => {
      this.liveKey = null
      await this.doc.apply(ops, label, this.applyOptions())
    })
  }

  /**
   * One value of a drag under `key`: it replaces the drag's previous value in the history,
   * so the whole drag is one undo step. Values that come faster than the document applies
   * them are skipped, the last always applied.
   */
  live(key: string, ops: SceneOp[], label: string) {
    const queued = this.pendingLive !== null
    this.pendingLive = { key, ops, label }
    if (queued) return
    void this.run(async () => {
      const next = this.pendingLive!
      this.pendingLive = null
      await this.doc.settled()
      // a step the AI made since stays
      if (this.liveKey === next.key && this.liveStep === this.doc.stepId) this.doc.undo()
      this.liveKey = null
      await this.doc.apply(next.ops, next.label, this.applyOptions())
      this.liveKey = next.key
      this.liveStep = this.doc.stepId
    })
  }

  /** the drag ended: its last value stays as one undo step */
  endLive(): Promise<void> {
    return this.run(() => {
      this.liveKey = null
    })
  }

  /** an edit, or a drag's value when `key` is given */
  private change(ops: SceneOp[], label: string, key?: string): Promise<void> {
    if (key) {
      this.live(key, ops, label)
      return this.chain
    }
    return this.edit(ops, label)
  }

  /** after a batch of the AI: one that fails is taken back, which an Undo meanwhile would mix up */
  undo(): Promise<void> {
    return this.run(async () => {
      await this.doc.settled()
      this.liveKey = null
      this.doc.undo()
    })
  }

  redo(): Promise<void> {
    return this.run(async () => {
      await this.doc.settled()
      this.liveKey = null
      this.doc.redo()
    })
  }

  /**
   * adds a node at the top of the scene, selects it and frames it as Frame selection does,
   * so a small object is not left tiny (owner decision 2026-11-12); undo leaves the view
   */
  async add(node: NodeSpec, label = this.t('opAdd')): Promise<string> {
    // one selection: the new object, not a mesh still in edit mode
    this.leaveEditMode()
    const id = this.mintId()
    this.message = ''
    await this.run(async () => {
      this.liveKey = null
      await this.doc.apply([{ op: 'add', node, id }], label, this.applyOptions())
      // its size is known only now: added again beside what it stands in, still one undo step
      const x = node.position ? null : this.view?.beside(id)
      if (typeof x !== 'number') return
      this.doc.undo()
      const beside: NodeSpec = { ...node, position: [round6(x), 0, 0] }
      await this.doc.apply([{ op: 'add', node: beside, id }], label, this.applyOptions())
    })
    if (this.nodes.has(id)) {
      this.select([id])
      this.frameSelection()
    }
    return id
  }

  addPrimitive(shape: PrimitiveShape) {
    return this.add({ kind: 'primitive', shape, name: this.t(`shape_${shape}`) })
  }

  addLight(light: LightType) {
    // above the scene, so a new light shines on what is there
    return this.add({ kind: 'light', light, name: this.t(`light_${light}`), position: [2, 4, 3] })
  }

  addCamera(camera: CameraType = 'perspective') {
    return this.add({ kind: 'camera', camera, name: this.t('camera'), position: [0, 1.6, 5] })
  }

  addRecipe(recipe: Recipe, name?: string) {
    return this.add({ kind: 'recipe', recipe, name: name ?? recipe.name })
  }

  /** model files (Add › Model from file, or dropped on the viewport), each one undo step */
  async addModels(files: ModelFile[]) {
    const failed: string[] = []
    for (const file of files) {
      try {
        // the view's renderer reads KTX2 textures
        const renderer = this.view?.renderer
        const asset = await this.doc.addAsset(file.bytes, file.name, renderer ? { renderer } : {})
        await this.add({ kind: 'model', asset, name: baseName(file.name) })
      } catch (error) {
        failed.push(this.cannotAdd(file, error))
      }
    }
    // every file that failed says so, not only the last
    if (failed.length) this.message = failed.join(' · ')
  }

  private cannotAdd(file: ModelFile, error: unknown): string {
    return this.t('cannotOpenModel', {
      name: file.name,
      error: error instanceof Error ? error.message : String(error),
    })
  }

  remove(ids = this.topSelected()) {
    if (!ids.length) return Promise.resolve()
    this.selection = this.selection.filter((id) => !ids.includes(id))
    return this.edit(
      ids.map((id) => ({ op: 'remove', id })),
      this.t('opDelete'),
    )
  }

  async duplicate(ids = this.topSelected()) {
    if (!ids.length) return
    const taken = new Set<string>()
    const copies = ids.map((id) => {
      const newId = this.mintId(taken)
      taken.add(newId)
      return { op: 'duplicate' as const, id, newId }
    })
    await this.edit(copies, this.t('opDuplicate'))
    this.select(copies.map((copy) => copy.newId))
  }

  /** a new group where the first selected node is, holding the selected nodes */
  async group(ids = this.topSelected()) {
    const first = ids[0]
    if (!first) return
    const parent = this.parentOf(first)
    const siblings = parent ? parent.children : this.tree
    const id = this.mintId()
    await this.edit(
      [
        {
          op: 'add',
          id,
          node: { kind: 'group', name: this.t('group') },
          ...(parent ? { parent: parent.id } : {}),
          index: siblings.findIndex((node) => node.id === first),
        },
        ...ids.map((child): SceneOp => ({ op: 'move', id: child, parent: id })),
      ],
      this.t('opGroup'),
    )
    this.select([id])
  }

  rename(id: string, name: string) {
    const node = this.find(id)
    const trimmed = name.trim()
    if (!node || !trimmed || trimmed === node.name) return Promise.resolve()
    return this.edit([{ op: 'rename', id, name: trimmed }], this.t('opRename'))
  }

  setVisible(id: string, visible: boolean) {
    return this.edit([{ op: 'visible', id, visible }], this.t('opVisible'))
  }

  /**
   * Drop `id` before, after or inside `target` in the outliner. The index counts the new
   * parent's children without the moved node.
   */
  moveNode(id: string, target: string, place: DropPlace) {
    if (id === target) return Promise.resolve()
    // never into itself or its own children
    for (let p: SceneNode | null | undefined = this.find(target); p; p = this.parentOf(p.id))
      if (p.id === id) return Promise.resolve()
    let parent: SceneNode | null
    let index: number
    if (place === 'inside') {
      parent = this.find(target) ?? null
      index = (parent?.children ?? []).filter((node) => node.id !== id).length
    } else {
      parent = this.parentOf(target)
      const siblings = (parent ? parent.children : this.tree).filter((node) => node.id !== id)
      index = siblings.findIndex((node) => node.id === target) + (place === 'after' ? 1 : 0)
    }
    return this.edit(
      [{ op: 'move', id, ...(parent ? { parent: parent.id } : {}), index }],
      this.t('opMove'),
    )
  }

  /** one axis of position, rotation or scale */
  setTransform(
    id: string,
    part: 'position' | 'rotation' | 'scale',
    axis: 0 | 1 | 2,
    value: number,
    drag?: boolean,
  ) {
    const node = this.find(id)
    if (!node || !Number.isFinite(value)) return Promise.resolve()
    const next = [...node[part]] as Vec3
    next[axis] = part === 'scale' ? Math.max(MIN_SCALE, value) : value
    return this.change(
      [{ op: 'transform', id, [part]: next }],
      this.t('opTransform'),
      drag ? `${id}:${part}:${axis}` : undefined,
    )
  }

  /** primitive sizes, recipe values, light and camera properties */
  setParams(id: string, params: Record<string, number | string | boolean>, drag?: boolean) {
    return this.change(
      [{ op: 'set', id, params }],
      this.t('opChange'),
      drag ? `${id}:set:${Object.keys(params).join()}` : undefined,
    )
  }

  /**
   * A recipe's parameter values: one rebuild, which may take a second or two (CSG), so a
   * slider applies its value on release only and the panel shows it is building.
   */
  async setRecipeParams(id: string, params: Record<string, number>) {
    this.building++
    try {
      await this.edit([{ op: 'set', id, params }], this.t('opChange'))
    } finally {
      this.building--
    }
  }

  setMaterial(id: string, material: MaterialSpec, drag?: boolean) {
    return this.change(
      [{ op: 'material', id, material }],
      this.t('opMaterial'),
      drag ? `${id}:material:${Object.keys(material).join()}` : undefined,
    )
  }

  /** a picture file as the material's image; one that cannot be read says so */
  async setPicture(id: string, file: ModelFile | null) {
    if (!file) return this.setMaterial(id, { map: null })
    let asset: string
    try {
      asset = await this.doc.addAsset(file.bytes, file.name)
    } catch (error) {
      this.message = this.cannotAdd(file, error)
      return
    }
    return this.setMaterial(id, { map: asset })
  }

  setScene(settings: Partial<SceneSettings>, drag?: boolean) {
    return this.change(
      [{ op: 'scene', ...settings }],
      this.t('opScene'),
      drag ? `scene:${Object.keys(settings).join()}` : undefined,
    )
  }

  /** the arrow keys: the selection by the snap step on the ground plane */
  nudge(dx: number, dz: number) {
    const ids = this.topSelected()
    if (!ids.length) return Promise.resolve()
    const ops = ids.flatMap((id): SceneOp[] => {
      const node = this.find(id)
      if (!node) return []
      const [x, y, z] = node.position
      return [
        {
          op: 'transform',
          id,
          position: [round6(x + dx * SNAP.move), y, round6(z + dz * SNAP.move)],
        },
      ]
    })
    return this.edit(ops, this.t('opTransform'))
  }

  /* ---------- modelling (scene3d.md, Phase 2: modelling) ---------- */

  /** Tab, or Edit mesh: edit mode on the selected mesh node, or back to objects */
  async toggleEditMode() {
    if (this.editMode) return this.leaveEditMode()
    const { enterEditMode } = await import('./editmode')
    await enterEditMode(this)
  }

  leaveEditMode() {
    this.editMode?.close()
    this.editMode = null
  }

  /** two mesh nodes selected: Boolean can join, cut or intersect them */
  get canBoolean(): boolean {
    return (
      this.selection.length === 2 &&
      this.selection.every((id) =>
        ['primitive', 'recipe', 'model'].includes(this.find(id)?.kind ?? ''),
      )
    )
  }

  /** the second selected node joined to, cut from or intersected with the first, which keeps the result */
  async boolean(mode: 'union' | 'subtract' | 'intersect') {
    const [a, b] = this.selection
    if (!a || !b || !this.canBoolean) return
    await this.edit([{ op: 'boolean', a, b, mode }], this.t('opBoolean'))
    if (this.nodes.has(a)) this.select([a])
  }

  dispose() {
    this.leaveEditMode()
    this.stop()
    clearTimeout(this.poseTimer)
    this.timeline?.dispose()
    this.timeline = null
  }
}
