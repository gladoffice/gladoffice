// SPDX-License-Identifier: Apache-2.0
/**
 * Edit mode (docs/spec/scene3d.md, Phase 2: modelling, Edit mode): the vertices, edges and
 * faces of one mesh node, their selection, and the tools. Every tool is one `mesh`
 * operation through the controller, so one undo step; a tool with parameters previews
 * live on the mesh (without history) until Apply or Cancel. The editor imports this
 * module the first time edit mode is entered.
 */
import { IS_MAC } from '@gladoffice/i18n'
import type { SceneController } from '../controller.svelte'
import type { Key } from '../i18n'
import {
  MeshEditError,
  applyMeshEdit,
  boxSelect,
  combineSelection,
  convertSelection,
  fromGeometry,
  partCount,
  partOf,
  selectAll,
  selectLinked,
  selectNone,
  selectedEdges,
  selectedFaces,
  selectedVerts,
  vertexCount,
  type EditMesh,
  type EditOverlay,
  type Geometry,
  type MeshEdit,
  type MeshSelection,
  type MeshTool,
  type SelectMode,
} from './core'

/** a tool of the strip: its mesh tool, fixed parameters, and the parameters its panel shows */
export type ToolId =
  | 'extrude'
  | 'inset'
  | 'bevel'
  | 'loopCut'
  | 'merge'
  | 'fill'
  | 'subdivide'
  | 'flip'
  | 'recalcNormals'
  | 'smooth'
  | 'flat'
  | 'deleteVertex'
  | 'deleteEdge'
  | 'deleteFace'
  | 'dissolve'

export interface NumberParam {
  name: string
  label: Key
  value: number
  step: number
  min?: number
  max?: number
  integer?: boolean
}
export interface ChoiceParam {
  name: string
  label: Key
  value: string
  options: { value: string; label: Key }[]
}
export interface FlagParam {
  name: string
  label: Key
  value: boolean
}
export type Param = NumberParam | ChoiceParam | FlagParam

interface ToolDef {
  tool: MeshTool
  label: Key
  fixed?: Record<string, unknown>
  params?: () => Param[]
}

const distance = (value: number, min?: number): NumberParam => ({
  name: 'distance',
  label: 'meshParam_distance',
  value,
  step: 0.01,
  ...(min !== undefined ? { min } : {}),
})

export const TOOLS: Record<ToolId, ToolDef> = {
  extrude: {
    tool: 'extrude',
    label: 'mesh_extrude',
    params: () => [
      distance(0.2),
      { name: 'individual', label: 'meshParam_individual', value: false },
    ],
  },
  inset: {
    tool: 'inset',
    label: 'mesh_inset',
    params: () => [
      distance(0.05, 0.001),
      { name: 'individual', label: 'meshParam_individual', value: false },
    ],
  },
  bevel: {
    tool: 'bevel',
    label: 'mesh_bevel',
    params: () => [
      { name: 'width', label: 'meshParam_width', value: 0.05, step: 0.01, min: 0.001 },
      {
        name: 'segments',
        label: 'meshParam_segments',
        value: 1,
        step: 1,
        min: 1,
        max: 8,
        integer: true,
      },
    ],
  },
  loopCut: {
    tool: 'loopCut',
    label: 'mesh_loopCut',
    params: () => [
      { name: 'cuts', label: 'meshParam_cuts', value: 1, step: 1, min: 1, max: 16, integer: true },
      { name: 'slide', label: 'meshParam_slide', value: 0, step: 0.01, min: -0.99, max: 0.99 },
    ],
  },
  merge: {
    tool: 'merge',
    label: 'mesh_merge',
    params: () => [
      {
        name: 'at',
        label: 'meshParam_at',
        value: 'center',
        options: [
          { value: 'center', label: 'meshAt_center' },
          { value: 'last', label: 'meshAt_last' },
          { value: 'distance', label: 'meshAt_distance' },
        ],
      },
      { name: 'distance', label: 'meshParam_distance', value: 0.001, step: 0.001, min: 0 },
    ],
  },
  fill: { tool: 'fill', label: 'mesh_fill' },
  subdivide: { tool: 'subdivide', label: 'mesh_subdivide' },
  flip: { tool: 'flip', label: 'mesh_flip' },
  recalcNormals: { tool: 'recalcNormals', label: 'mesh_recalcNormals' },
  smooth: { tool: 'shade', label: 'mesh_smooth', fixed: { smooth: true } },
  flat: { tool: 'shade', label: 'mesh_flat', fixed: { smooth: false } },
  deleteVertex: { tool: 'delete', label: 'meshDeleteVertices', fixed: { what: 'vertex' } },
  deleteEdge: { tool: 'delete', label: 'meshDeleteEdges', fixed: { what: 'edge' } },
  deleteFace: { tool: 'delete', label: 'meshDeleteFaces', fixed: { what: 'face' } },
  dissolve: { tool: 'dissolve', label: 'meshDissolve' },
}

export interface Panel {
  id: ToolId
  params: Param[]
  /** why the tool refuses the present values, or '' */
  error: string
}

export interface Counts {
  verts: number
  edges: number
  faces: number
  selVerts: number
  selEdges: number
  selFaces: number
}

/** the view's part edit mode needs (the real view has it; a view without WebGL does not) */
interface OverlayView {
  editOverlay?: () => Promise<EditOverlay>
}

export class EditSession {
  /** before edit mode opens on a primitive or a recipe: the notice that it becomes a plain mesh */
  notice = $state<'primitive' | 'recipe' | null>(null)
  mode = $state<SelectMode>('face')
  mesh = $state.raw<EditMesh | null>(null)
  selection = $state.raw<MeshSelection>(selectNone('face'))
  part = $state(0)
  parts = $state(1)
  panel = $state.raw<Panel | null>(null)
  /** the Delete menu (X, Delete) */
  deleting = $state(false)
  /** box select's rectangle, in the viewport's pixels */
  rect = $state.raw<{ x0: number; y0: number; x1: number; y1: number } | null>(null)

  /** a tool's live result, which the status line counts */
  shown = $state.raw<{ mesh: EditMesh; selection: MeshSelection } | null>(null)

  readonly counts = $derived.by((): Counts => {
    const mesh = this.shown?.mesh ?? this.mesh
    if (!mesh) return { verts: 0, edges: 0, faces: 0, selVerts: 0, selEdges: 0, selFaces: 0 }
    const sel = this.shown?.selection ?? this.selection
    return {
      verts: vertexCount(mesh),
      edges: selectedEdges(mesh, { mode: 'face', faces: mesh.faces.map((_, i) => i) }).length,
      faces: mesh.faces.length,
      selVerts: selectedVerts(mesh, sel).length,
      selEdges: selectedEdges(mesh, sel).length,
      selFaces: selectedFaces(mesh, sel).length,
    }
  })

  private overlay: EditOverlay | null = null
  /** a tool's live result on the mesh: the geometry it replaced */
  private preview: { geometry: Geometry; shown: Geometry; selection: MeshSelection } | null = null
  private closed = false
  /** a save writes the committed mesh: the preview waits off the object */
  private writing = false

  constructor(
    readonly c: SceneController,
    readonly id: string,
  ) {}

  /** the edited mesh object of the document */
  private get object() {
    return partOf(this.c.doc.node(this.id), this.part)
  }

  private get kind() {
    return this.c.find(this.id)?.kind
  }

  /** opens edit mode: after the notice for a primitive or a recipe */
  async open() {
    const kind = this.kind
    if (kind === 'primitive' || kind === 'recipe') this.notice = kind
    else await this.start()
  }

  /** the notice's Edit mesh: a recipe becomes one mesh now (one undo step), a primitive with its first edit */
  async proceed() {
    const kind = this.notice
    this.notice = null
    if (kind === 'recipe') await this.c.edit([{ op: 'mesh', id: this.id }], this.c.t('opMesh'))
    await this.start()
  }

  private async start() {
    if (this.closed) return
    if (!this.read()) return
    const view = this.c.view as OverlayView | null
    if (view?.editOverlay) {
      const overlay = await view.editOverlay()
      if (this.closed) return overlay.dispose()
      this.overlay = overlay
      overlay.onDrag((matrix, done) => this.drag(matrix, done))
      this.show()
    }
  }

  /** reads the mesh from the document again; false (and edit mode closes) when it cannot */
  private read(): boolean {
    const kind = this.kind
    const object = this.object
    if (!object || (kind !== 'primitive' && kind !== 'model')) {
      this.c.leaveEditMode()
      return false
    }
    try {
      this.mesh = fromGeometry(object.geometry)
    } catch (error) {
      this.c.message = error instanceof Error ? error.message : String(error)
      this.c.leaveEditMode()
      return false
    }
    this.parts = partCount(this.c.doc.node(this.id))
    this.selection = this.clamp(this.selection)
    return true
  }

  /** the selection without elements the mesh no longer has */
  private clamp(sel: MeshSelection): MeshSelection {
    const mesh = this.mesh
    if (!mesh) return sel
    const v = vertexCount(mesh)
    if (sel.mode === 'vertex')
      return { mode: 'vertex', verts: (sel.verts ?? []).filter((i) => i < v) }
    if (sel.mode === 'edge')
      return { mode: 'edge', edges: (sel.edges ?? []).filter(([a, b]) => a < v && b < v) }
    return { mode: 'face', faces: (sel.faces ?? []).filter((f) => f < mesh.faces.length) }
  }

  private show(mesh = this.mesh) {
    this.overlay?.show(this.object ?? null, mesh, this.selection)
  }

  /** after a document change (the controller's refresh) */
  refresh() {
    if (this.notice || this.closed) return
    const object = this.object
    if (this.preview) {
      // our own preview is still on the mesh: nothing to read again
      if (object?.geometry === this.preview.shown || this.writing) return
      // the document put another geometry there (an undo): the preview goes
      this.preview = null
      this.shown = null
      this.panel = null
    }
    if (this.read()) this.show()
  }

  /* ---------- selection ---------- */

  select(selection: MeshSelection) {
    this.selection = selection
    this.mode = selection.mode
    this.show()
  }

  setMode(mode: SelectMode) {
    if (!this.mesh) return
    this.mode = mode
    this.selection = convertSelection(this.mesh, this.selection, mode)
    this.show()
  }

  /** Ctrl/⌘+A: everything, or nothing when everything is selected */
  selectAll() {
    if (!this.mesh) return
    const all = selectAll(this.mesh, this.mode)
    const none = this.counts.selVerts === this.counts.verts
    this.select(none ? selectNone(this.mode) : all)
  }

  linked() {
    if (this.mesh) this.select(selectLinked(this.mesh, this.selection))
  }

  /** a click in the viewport (CSS pixels from its corner): Shift adds or removes, Alt takes an edge loop */
  click(x: number, y: number, shift: boolean, alt: boolean) {
    if (!this.overlay || !this.mesh || this.panel) return
    const pick = this.overlay.pick(x, y, this.mode)
    const picked = pick ? this.overlay.selectionOf(pick, alt) : null
    if (!picked) return shift ? undefined : this.select(selectNone(this.mode))
    this.select(shift ? combineSelection(this.mesh, this.selection, picked, 'toggle') : picked)
  }

  /**
   * A press in the viewport: on empty space (no element of the mesh under it) a drag is box
   * select, and the orbit does not see it. True when edit mode took the press.
   */
  pointerdown(event: PointerEvent, host: HTMLElement): boolean {
    if (event.button !== 0 || !this.overlay || !this.mesh || this.panel) return false
    const box = host.getBoundingClientRect()
    const x = event.clientX - box.left
    const y = event.clientY - box.top
    if (this.overlay.pick(x, y, this.mode) || this.overlay.pick(x, y, 'face')) return false
    event.stopPropagation()
    const shift = event.shiftKey
    const move = (e: PointerEvent) =>
      (this.rect = { x0: x, y0: y, x1: e.clientX - box.left, y1: e.clientY - box.top })
    const up = (e: PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      move(e)
      const r = this.rect
      this.rect = null
      if (!r || Math.hypot(r.x1 - r.x0, r.y1 - r.y0) <= 4 || !this.mesh || !this.overlay) {
        if (!shift) this.select(selectNone(this.mode))
        return
      }
      const inside = boxSelect(this.mesh, this.overlay.projectedPoints(), r, this.mode)
      this.select(shift ? combineSelection(this.mesh, this.selection, inside, 'add') : inside)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return true
  }

  /* ---------- tools ---------- */

  private edit(tool: ToolId, values: Record<string, unknown> = {}): MeshEdit {
    const def = TOOLS[tool]
    return { tool: def.tool, params: { ...values, ...def.fixed }, selection: this.selection }
  }

  /** a tool from the strip, a key or the Delete menu: with parameters it opens its panel */
  use(tool: ToolId) {
    if (!this.mesh || !this.object) return
    this.cancel()
    this.deleting = false
    const def = TOOLS[tool]
    if (!def.params) {
      const result = this.run(this.edit(tool))
      if (typeof result === 'string') this.panel = { id: tool, params: [], error: result }
      else void this.commit(tool, this.edit(tool), result.selection)
      return
    }
    this.preview = null
    this.panel = { id: tool, params: def.params(), error: '' }
    this.update()
  }

  /** one of the panel's values */
  setValue(name: string, value: number | string | boolean) {
    const panel = this.panel
    if (!panel) return
    this.panel = {
      ...panel,
      params: panel.params.map((p) => (p.name === name ? ({ ...p, value } as Param) : p)),
    }
    this.update()
  }

  private values(): Record<string, unknown> {
    return Object.fromEntries((this.panel?.params ?? []).map((p) => [p.name, p.value]))
  }

  /** the panel's tool on the original mesh, shown live without history */
  private update() {
    const panel = this.panel
    const object = this.object
    if (!panel || !object) return
    const original = this.preview?.geometry ?? object.geometry
    let result: ReturnType<typeof applyMeshEdit>
    try {
      result = applyMeshEdit(original, this.edit(panel.id, this.values()))
    } catch (error) {
      this.restore()
      this.panel = { ...panel, error: reason(error) }
      this.show()
      this.c.view?.render()
      return
    }
    if (this.preview && this.preview.shown !== original) this.preview.shown.dispose()
    if (!this.writing) object.geometry = result.geometry
    this.preview = { geometry: original, shown: result.geometry, selection: result.selection }
    this.shown = { mesh: result.mesh, selection: result.selection }
    this.panel = { ...panel, error: '' }
    this.show(result.mesh)
    this.c.view?.render()
  }

  /**
   * `write` with the committed mesh on the object, never the preview a panel or a drag shows
   * (the writer reads the live scene), one opened meanwhile included; the preview comes back
   * after (shell.md, Save state)
   */
  async committed<T>(write: () => Promise<T>): Promise<T> {
    const object = this.object
    if (!object) return write()
    if (object.geometry === this.preview?.shown) object.geometry = this.preview.geometry
    this.writing = true
    try {
      return await write()
    } finally {
      this.writing = false
      if (this.preview && object.geometry === this.preview.geometry)
        object.geometry = this.preview.shown
      this.c.view?.render()
    }
  }

  /** the mesh as it was before the preview */
  private restore() {
    const object = this.object
    const preview = this.preview
    if (!preview) return
    if (object && object.geometry === preview.shown) object.geometry = preview.geometry
    preview.shown.dispose()
    this.preview = null
    this.shown = null
  }

  /** Apply (Enter): the panel's tool as one undo step */
  async apply() {
    const panel = this.panel
    if (!panel || panel.error || !this.preview) return
    const edit = this.edit(panel.id, this.values())
    const selection = this.preview.selection
    this.restore()
    this.panel = null
    await this.commit(panel.id, edit, selection)
  }

  /** Cancel (Escape): the mesh as it was */
  cancel() {
    if (!this.panel) return
    this.restore()
    this.panel = null
    this.show()
    this.c.view?.render()
  }

  /** a tool's result without its panel, or why it is refused */
  private run(edit: MeshEdit): ReturnType<typeof applyMeshEdit> | string {
    try {
      return applyMeshEdit(this.object!.geometry, edit)
    } catch (error) {
      return reason(error)
    }
  }

  private async commit(tool: ToolId, edit: MeshEdit, selection: MeshSelection) {
    await this.c.edit(
      [{ op: 'mesh', id: this.id, ...(this.part ? { part: this.part } : {}), edit }],
      this.c.t(TOOLS[tool].label),
    )
    this.select(this.clamp(selection))
  }

  /** a gizmo drag on the selection: live on the mesh, one `transform` edit at its end */
  private drag(matrix: number[], done: boolean) {
    const object = this.object
    if (!object || !this.mesh) return
    const edit: MeshEdit = { tool: 'transform', params: { matrix }, selection: this.selection }
    const original = this.preview?.geometry ?? object.geometry
    if (done) {
      this.restore()
      void this.c.edit(
        [{ op: 'mesh', id: this.id, ...(this.part ? { part: this.part } : {}), edit }],
        this.c.t('opTransform'),
      )
      return
    }
    try {
      const result = applyMeshEdit(original, edit)
      if (this.preview && this.preview.shown !== original) this.preview.shown.dispose()
      if (!this.writing) object.geometry = result.geometry
      this.preview = { geometry: original, shown: result.geometry, selection: this.selection }
      this.show(result.mesh)
    } catch {
      // a move the mesh refuses (it would fold a face flat) is not shown
    }
  }

  /** another part of a model */
  setPart(part: number) {
    if (part === this.part || part < 0 || part >= this.parts) return
    this.cancel()
    this.part = part
    this.selection = selectNone(this.mode)
    if (this.read()) this.show()
  }

  /* ---------- keys (scene3d.md, Phase 2: modelling, the key map) ---------- */

  /** a key in the editor; true when edit mode used it */
  keydown(event: KeyboardEvent): boolean {
    const mod = IS_MAC ? event.metaKey : event.ctrlKey
    const key = event.key.toLowerCase()
    const take = (fn: () => unknown) => {
      event.preventDefault()
      void fn()
      return true
    }
    if (this.notice) {
      if (key === 'escape' || key === 'tab') return take(() => this.c.leaveEditMode())
      if (key === 'enter') return take(() => this.proceed())
      // nothing else acts on the object while the notice asks
      return !mod
    }
    if (this.panel) {
      if (key === 'enter' && !this.panel.error) return take(() => this.apply())
      if (key === 'escape') return take(() => this.cancel())
      // undo and redo close the panel first
      if (mod && (key === 'z' || key === 'y')) this.cancel()
      if (mod) return false
    }
    if (mod) {
      if (key === 'a') return take(() => this.selectAll())
      if (key === 'b') return take(() => this.use('bevel'))
      if (key === 'r') return take(() => this.use('loopCut'))
      // no Duplicate of the object while its mesh is edited
      return key === 'd' ? take(() => undefined) : false
    }
    if (event.altKey) return false
    if (key === 'escape' && this.deleting) return take(() => (this.deleting = false))
    if (key === 'tab' || key === 'escape') return take(() => this.c.leaveEditMode())
    if (key === '1') return take(() => this.setMode('vertex'))
    if (key === '2') return take(() => this.setMode('edge'))
    if (key === '3') return take(() => this.setMode('face'))
    if (key === 'l') return take(() => this.linked())
    // E is Extrude here: T turns the selection (Rotate)
    if (key === 't') return take(() => this.c.setTool('rotate'))
    if (key === 'e') return take(() => this.use('extrude'))
    if (key === 'i') return take(() => this.use('inset'))
    if (key === 'm') return take(() => this.use('merge'))
    if (key === 'f') return take(() => this.use('fill'))
    if (key === 'x' || key === 'delete' || key === 'backspace')
      return take(() => (this.deleting = !this.deleting))
    // the arrows nudge objects, not a mesh
    return key.startsWith('arrow')
  }

  /** leaves edit mode (the controller's `leaveEditMode` calls this) */
  close() {
    this.closed = true
    this.cancel()
    this.overlay?.dispose()
    this.overlay = null
  }
}

function reason(error: unknown): string {
  if (error instanceof MeshEditError) return error.message
  return error instanceof Error ? error.message : String(error)
}
