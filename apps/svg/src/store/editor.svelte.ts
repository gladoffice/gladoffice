// SPDX-License-Identifier: Apache-2.0
import { getContext, setContext } from 'svelte'
import { COMPARED, documentEdits } from '@gladoffice/platform/document-edits'
import { trimmed } from '@gladoffice/platform/history-size'
import { showToast } from '@gladoffice/ui/toast-bus'
import { boneWorldMatrices, ikBoneIds, poseAt, stretchedMatrices, validIk } from '../bones/pose'
import type { Pose, PosePatch } from '../bones/types'
import { displayProjectAt } from '../engine/apply'
import type { AnchorRef } from '../engine/path-edit'
import { applyMatrix, outlineCache } from '../model/geometry'
import type { Matrix } from '../model/geometry'
import { nestsTooDeep, TOO_DEEP } from '../model/levels'
import {
  loadLocale,
  msg,
  resolveLocale,
  translate,
  type TranslationMessage,
  type TranslationVars,
} from '../i18n'
import { createBlankProject } from '../model/factories'
import type { Bone, BoneId, NodeId, Project, SceneNode, Vec2 } from '../model/types'
import { prepareAnimationAwareCommand } from './animation-interceptor'
import type { Command } from './commands'
import { heldBytes } from './history-size'
import type { ExportFormat } from '../components/ExportDialog/formats'

/**
 * The state of one SVG editor tab. `mountEditor` creates one per tab and hands
 * it to the components through Svelte context; nothing here is module-level, so
 * two tabs on one page never share a document, a selection or an undo history.
 */

export type ToolName =
  | 'select'
  | 'node'
  | 'hand'
  | 'zoom'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'shape'
  | 'pen'
  | 'text'
  | 'bone'
export type EditorMode = 'design' | 'animate'

/** One anchor of one path: the unit the Node tool selects. */
export interface AnchorSelection extends AnchorRef {
  nodeId: NodeId
}

/** What the editor asks of the page it is mounted in. */
export interface EditorHost {
  /** Ask the shell to run a file command (Mod+S, Mod+Shift+S, Mod+O). */
  request(command: 'save' | 'save-as' | 'open'): void
  /** Save an export where the user picks; false when they closed the dialog. */
  exportFile(file: { name: string; bytes: Uint8Array; mimeType: string }): Promise<boolean>
  /** Waits for the file still being imported into this drawing; rejects when there is none to write. */
  imported?(): Promise<void>
  /** An export runs, in words, or ended (null): closing the tab would stop it. */
  onBusy?(message: string | null): void
  /** Puts unsaved work in the recovery copies (`EditorContext.keepWork`). */
  keepWork?(): Promise<boolean>
  /** A file the user picks to read (Import Lottie); null when cancelled. */
  pickFile(accept: string[]): Promise<{ name: string; bytes: Uint8Array } | null>
  /** Opens a derived, unsaved document in a new tab; absent when the host cannot. */
  openNew?(file: { name: string; bytes: Uint8Array; mimeType: string }): void
  /** The document's tab name without the extension; undefined for a new drawing. */
  documentName?(): string | undefined
  /**
   * The shell's SVG asset library in insert mode (the Assets button): the chosen asset comes
   * back as the handle's `insertLibraryItem`; absent when the host has no libraries.
   */
  openAssets?(): void
  /** the library's insert address, so the Assets button is a link (shell.md, Links to routes) */
  assetsHref?: string
}

const detachedHost: EditorHost = {
  request: () => undefined,
  exportFile: async () => false,
  pickFile: async () => null,
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)]
}

/** A bone as the canvas overlay draws it at the playhead, in artboard space. */
export interface DisplayedBone {
  id: BoneId
  /** the pivot */
  origin: Vec2
  /** `length` along the bone's x axis; the origin for a zero-length bone */
  tip: Vec2
  /** the bone's world matrix in the displayed pose */
  world: Matrix
  /** the target of an IK constraint */
  ikTarget: boolean
  /** a bone of an IK chain (its rotation is solved) */
  inIk: boolean
}

/**
 * Bone values shown at the playhead that are not written anywhere (Animate mode with
 * auto-key off). It shows only until the next seek or document change.
 */
interface BonePreview {
  seek: number
  /** the document's, which an undo back to the same project changes too */
  revision: number
  patch: PosePatch
}

interface HistoryEntry {
  mergeKey: string | undefined
  after: Project
  undoProject: Project
  /** about what the step alone keeps alive (history-size.ts) */
  bytes: number
  /** Revision this entry leads to, and the one undoing it returns to. */
  revision: number
  previousRevision: number
  /** the layers selected before the step */
  selected: NodeId[]
  selectedAtUndo?: NodeId[]
}

class DocumentState {
  readonly #editor: Editor
  #project = $state.raw<Project>(createBlankProject())
  /**
   * Counts every change of the project: an edit, an undo or redo, an AI edit, another file.
   * Unlike `historyRevision` it never comes back to a value, so undo then redo is a change.
   */
  revision = $state(0)

  get project(): Project {
    return this.#project
  }

  set project(project: Project) {
    this.#project = project
    this.revision += 1
  }
  commandRevision = $state(0)
  /** Identifies the current position in the history, not how far it travelled. */
  historyRevision = $state(0)
  /** The `historyRevision` that was last written to disk. */
  savedRevision = $state(0)
  /** It opened with edits its file lacks (`EditorContext.unsaved`); the next save ends that. */
  openedUnsaved = $state(false)
  #undoStack = $state.raw<HistoryEntry[]>([])
  #redoStack = $state.raw<HistoryEntry[]>([])
  #revisionSequence = 0
  /**
   * The document's changes, an undo and a redo included (docs/spec/shell.md, Save state); the
   * mount gives the ones it tells the shell.
   */
  edits = documentEdits({ onDirty() {} })

  constructor(editor: Editor, project?: Project) {
    this.#editor = editor
    if (project) this.project = project
  }

  #changed(): void {
    this.edits.changed(COMPARED)
  }

  execute(command: Command): void {
    const before = this.project
    const effectiveCommand = prepareAnimationAwareCommand(
      command,
      before,
      this.#editor.playback.currentTime,
      this.#editor.timeline.autoKey,
      this.#editor.mode.mode === 'design' ? null : this.#editor.playback.currentTime,
      this.#editor.posePatch,
    )
    const after = effectiveCommand.apply(before)
    if (after === before) {
      if (effectiveCommand.bonePreview) this.#editor.previewBones(effectiveCommand.bonePreview)
      return
    }

    if (nestsTooDeep(after, before)) {
      this.#editor.showToast(TOO_DEEP, 'error')
      return
    }

    const { mergeKey } = effectiveCommand
    const last = this.#undoStack.at(-1)
    const merged = mergeKey && last?.mergeKey === mergeKey ? last : undefined
    const undoProject = merged?.undoProject ?? effectiveCommand.invert(before)
    const revision = ++this.#revisionSequence
    this.#undoStack = trimmed([
      ...(merged ? this.#undoStack.slice(0, -1) : this.#undoStack),
      {
        mergeKey,
        after,
        undoProject,
        bytes: heldBytes(undoProject, after),
        revision,
        previousRevision: merged?.previousRevision ?? this.historyRevision,
        selected: merged?.selected ?? this.#editor.selection.selectedIds,
      },
    ])
    this.#redoStack = []
    this.project = after
    this.commandRevision += 1
    this.historyRevision = revision
    if (effectiveCommand.bonePreview) this.#editor.previewBones(effectiveCommand.bonePreview)
    this.#changed()
  }

  undo(): void {
    const entry = this.#undoStack.at(-1)
    if (!entry) return
    this.#undoStack = this.#undoStack.slice(0, -1)
    this.#redoStack = [...this.#redoStack, entry]
    this.project = entry.undoProject
    this.historyRevision = entry.previousRevision
    const [now, then] = [entry.after.nodes, entry.undoProject.nodes]
    // grouped, deleted, duplicated…: what is selected now may be gone or no longer meant
    if (Object.keys({ ...now, ...then }).some((id) => !now[id] || !then[id])) {
      entry.selectedAtUndo = this.#editor.selection.selectedIds
      this.#editor.selection.selectedIds = entry.selected
      if (entry.selected.length > 0) this.#editor.selection.selectedBoneId = null
    }
    this.#editor.keepViewState(entry.after)
    this.#changed()
  }

  redo(): void {
    const entry = this.#redoStack.at(-1)
    if (!entry) return
    this.#redoStack = this.#redoStack.slice(0, -1)
    this.#undoStack = [...this.#undoStack, entry]
    this.project = entry.after
    this.historyRevision = entry.revision
    const { selection } = this.#editor
    if (
      entry.selectedAtUndo &&
      selection.selectedIds === entry.selected &&
      !selection.selectedBoneId
    )
      selection.selectedIds = entry.selectedAtUndo
    this.#editor.keepViewState(entry.undoProject)
    this.#changed()
  }

  canUndo(): boolean {
    return this.#undoStack.length > 0
  }

  /** Whether Undo still leads back to `revision`: the oldest steps may have gone. */
  reaches(revision: number): boolean {
    return this.#undoStack.some((entry) => entry.previousRevision === revision)
  }

  canRedo(): boolean {
    return this.#redoStack.length > 0
  }

  isDirty(): boolean {
    return this.historyRevision !== this.savedRevision
  }

  /** The given revision (by default the current one) is what is on disk now. */
  markSaved(revision = this.historyRevision): void {
    this.savedRevision = revision
  }

  replaceProject(project: Project, resetHistory: boolean): void {
    const revision = ++this.#revisionSequence
    this.project = project
    this.historyRevision = revision
    if (resetHistory) {
      // A freshly loaded document starts clean, its outlines measured afresh.
      outlineCache.clear()
      this.#undoStack = []
      this.#redoStack = []
      this.savedRevision = revision
    } else this.#changed()
  }
}

/** Layers, or one bone: selecting either clears the other. */
class SelectionState {
  selectedIds = $state.raw<NodeId[]>([])
  /** the last selection that was made, not one an undo narrowed (the Node tool converts it) */
  chosen = $state.raw<NodeId[]>([])
  selectedBoneId = $state<BoneId | null>(null)

  select(ids: NodeId[], additive = false): void {
    this.chosen = this.selectedIds = unique(additive ? [...this.selectedIds, ...ids] : ids)
    if (this.selectedBoneId !== null) this.selectedBoneId = null
  }

  selectBone(id: BoneId | null): void {
    this.selectedBoneId = id
    if (id !== null && this.selectedIds.length > 0) this.selectedIds = []
  }

  clear(): void {
    this.selectedIds = []
    this.selectedBoneId = null
  }
}

/**
 * Which half of the editor is on screen. This is UI state: it never reaches the
 * project file, and the state never infers it — the action that loads a
 * document decides (see `defaultModeForProject`).
 */
class ModeState {
  mode = $state<EditorMode>('animate')
  /** Code mode is Design with the code pane (svg-editor.md, Code mode). */
  code = $state(false)

  setMode(mode: EditorMode, code = false): void {
    this.mode = mode
    this.code = code
  }
}

class PlaybackState {
  currentTime = $state(0)
  playing = $state(false)
  loop = $state(false)

  play(): void {
    this.playing = true
  }

  pause(): void {
    this.playing = false
  }

  /** Counts seeks, so a pose preview knows when the playhead moved (even back again). */
  seeks = $state(0)

  seek(time: number): void {
    this.currentTime = Number.isFinite(time) ? Math.max(0, time) : 0
    this.seeks += 1
  }

  setLoop(loop: boolean): void {
    this.loop = loop
  }
}

class TimelineState {
  /** Animate records by default (docs/spec/svg-editor.md, Editing and animation). */
  autoKey = $state(true)
  /** The "pose is not saved" toast was shown since auto-key last changed. */
  poseNoticeShown = false
  /** A height the user dragged the timeline to, in px; null sizes it to its rows. */
  height = $state<number | null>(null)
  selectedKeyframeIds = $state.raw<string[]>([])
  /** The curve editor shows in place of the rows (docs/spec/svg-editor.md, Curve editor). */
  curves = $state(false)
  expandedNodeIds = $state.raw<NodeId[]>([])

  setAutoKey(enabled: boolean): void {
    this.autoKey = enabled
    this.poseNoticeShown = false
  }

  setHeight(height: number | null): void {
    this.height = height
  }

  selectKeyframes(ids: string[], additive = false): void {
    this.selectedKeyframeIds = unique(additive ? [...this.selectedKeyframeIds, ...ids] : ids)
  }

  clearKeyframes(): void {
    this.selectedKeyframeIds = []
  }

  toggleNode(nodeId: NodeId): void {
    this.expandedNodeIds = this.expandedNodeIds.includes(nodeId)
      ? this.expandedNodeIds.filter((id) => id !== nodeId)
      : [...this.expandedNodeIds, nodeId]
  }

  revealNode(nodeId: NodeId): void {
    if (!this.expandedNodeIds.includes(nodeId))
      this.expandedNodeIds = [...this.expandedNodeIds, nodeId]
  }

  /** Bones whose track rows show (docs/spec/svg-bones.md, Editing: Timeline). */
  expandedBoneIds = $state.raw<BoneId[]>([])

  toggleBone(boneId: BoneId): void {
    this.expandedBoneIds = this.expandedBoneIds.includes(boneId)
      ? this.expandedBoneIds.filter((id) => id !== boneId)
      : [...this.expandedBoneIds, boneId]
  }

  revealBone(boneId: BoneId): void {
    if (!this.expandedBoneIds.includes(boneId))
      this.expandedBoneIds = [...this.expandedBoneIds, boneId]
  }
}

/** View options of one tab; never saved in the file. */
class ViewState {
  /** View › Show bones: the canvas bone overlay (on by default). */
  showBones = $state(true)
  /** Properties' Fill picker is open: a gradient fill has its handles on the canvas. */
  fillPickerOpen = $state(false)

  setShowBones(show: boolean): void {
    this.showBones = show
  }

  /** View › Snap: moves and resizes snap to shapes and the artboard (on by default). */
  snap = $state(true)

  setSnap(snap: boolean): void {
    this.snap = snap
  }

  /** the Keyboard shortcuts list is open: `?` or the zoom bar's button (editors.md,
   * Keyboard shortcuts button) */
  shortcutsOpen = $state(false)
  /** File › Export…'s dialog is open; `exportFormat`: the tab it opens on, from the search */
  exportOpen = $state(false)
  exportFormat = $state<ExportFormat | null>(null)

  /** View › Onion skin and Motion paths, Animate mode only (svg-bones.md, Onion skin and
   * motion paths): off by default */
  onionSkin = $state(false)
  motionPaths = $state(false)
  /** ghosts before and after the playhead, `step` frames apart */
  onion = $state<OnionSettings>({ ...DEFAULT_ONION })
}

/** The onion skin's settings (svg-bones.md, Onion skin and motion paths). */
export interface OnionSettings {
  before: number
  after: number
  step: number
}
export const DEFAULT_ONION: Readonly<OnionSettings> = { before: 2, after: 2, step: 2 }

class ToolState {
  active = $state<ToolName>('select')
  /** the Zoom tool's mode, from the zoom bar's Zoom menu: a click zooms out (Alt: in) */
  zoomOut = $state(false)
  /** the gallery shape the Shape tool draws (docs/spec/svg-editor.md, Basic shapes) */
  shapeId = $state<string | null>(null)
  /** Set by the canvas: drops the last point of a pen draft; false when there is none. */
  removeDraftPoint: () => boolean = () => false

  setTool(tool: ToolName): void {
    this.active = tool
  }
}

/**
 * A fit of the artboard (docs/spec/svg-editor.md, Zoom): `page` (Fit width & height,
 * Ctrl/Cmd+0, and what an artboard comes up with) and `width` (Fit width, Ctrl/Cmd+Alt+0)
 * as in the design editor, up to 200 %.
 */
export type FitMode = 'page' | 'width'
/** the zoom's range, 10 % to 800 % */
export const ZOOM_MIN = 0.1
export const ZOOM_MAX = 8
type FitViewport = (mode?: FitMode) => { zoom: number; panX: number; panY: number } | null

class ViewportState {
  zoom = $state(1)
  panX = $state(0)
  panY = $state(0)
  /** Set by the canvas, which knows its own size. */
  fitHandler: FitViewport | null = null

  setViewport(zoom: number, panX: number, panY: number): void {
    this.zoom = zoom
    this.panX = panX
    this.panY = panY
  }

  /** Zooms about the middle of the canvas, between 10 % and 800 %. */
  zoomTo(zoom: number): void {
    const next = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom))
    const ratio = next / (this.zoom || 1)
    this.setViewport(next, this.panX * ratio, this.panY * ratio)
  }

  zoomToFit(mode: FitMode = 'page'): void {
    if (!this.fit(mode)) this.setViewport(0.8, 0, 0)
  }

  /** the last fit; the view counts as fitted while it still shows it */
  #fit: { zoom: number; panX: number; panY: number; mode: FitMode } | null = null

  /** Fits the artboard when the canvas can measure it; false when it cannot. */
  fit(mode: FitMode = 'page'): boolean {
    const fitted = this.fitHandler?.(mode)
    if (!fitted) return false
    this.setViewport(fitted.zoom, fitted.panX, fitted.panY)
    this.#fit = { ...fitted, mode }
    return true
  }

  /** whether nothing zoomed or panned the view since its last fit, and that fit's kind */
  fittedAs(): FitMode | null {
    const f = this.#fit
    return f && f.zoom === this.zoom && f.panX === this.panX && f.panY === this.panY ? f.mode : null
  }
}

function anchorKey(ref: AnchorSelection): string {
  return `${ref.nodeId}:${ref.subpath}:${ref.index}`
}

function uniqueAnchors(refs: AnchorSelection[]): AnchorSelection[] {
  const seen = new Set<string>()
  return refs.filter((ref) => {
    const id = anchorKey(ref)
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })
}

/**
 * Anchor selection of the Node tool. It is UI state next to `selection` (which
 * holds layers): the two never replace each other, and leaving the Node tool
 * clears this one.
 */
class NodeEditState {
  selected = $state.raw<AnchorSelection[]>([])

  select(refs: AnchorSelection[], additive = false): void {
    this.selected = uniqueAnchors(additive ? [...this.selected, ...refs] : refs)
  }

  toggle(ref: AnchorSelection): void {
    const id = anchorKey(ref)
    const without = this.selected.filter((candidate) => anchorKey(candidate) !== id)
    this.selected = without.length === this.selected.length ? [...this.selected, ref] : without
  }

  clear(): void {
    if (this.selected.length > 0) this.selected = []
  }
}

/** Layers with what is in them, and the group each came from. */
export interface SnapshotSource {
  /** the kept definitions the nodes use */
  defs: string[]
  /** the namespace URI of each prefix its root declares */
  namespaces: Record<string, string>
}

export interface ClipboardSnapshot {
  roots: NodeId[]
  nodes: Record<NodeId, SceneNode>
  parents: Record<NodeId, NodeId | null>
  /** what the nodes need of the drawing they come from (brought-content.ts) */
  source?: SnapshotSource
}

export class Editor {
  readonly document: DocumentState
  readonly selection = new SelectionState()
  readonly mode = new ModeState()
  readonly playback = new PlaybackState()
  readonly timeline = new TimelineState()
  readonly tool = new ToolState()
  readonly viewport = new ViewportState()
  readonly view = new ViewState()
  readonly nodeEdit = new NodeEditState()
  readonly host: EditorHost
  /** Where this tab's keyboard shortcuts listen: its own container, never the window. */
  readonly keyTarget: EventTarget
  /** The language shown, an @gladoffice/i18n code; it changes once its dictionary is loaded. */
  lang = $state('en')
  /** The dictionary it reads. */
  readonly locale: string = $derived(resolveLocale(this.lang))
  /** The language last asked for: a slower fetch never overrides a later switch. */
  private requestedLang = 'en'
  theme = $state<'light' | 'dark'>('light')
  /** the copy pasted last and how often: each paste lands further from the first */
  pasted = { id: '', count: 0 }

  constructor(options: { project?: Project; host?: EditorHost; keyTarget?: EventTarget } = {}) {
    this.document = new DocumentState(this, options.project)
    this.host = options.host ?? detachedHost
    this.keyTarget = options.keyTarget ?? new EventTarget()
  }

  bonePreview = $state.raw<BonePreview | null>(null)

  /** The pose preview for the current time and document, if any. */
  readonly #posePatch: PosePatch | undefined = $derived.by(() => {
    const preview = this.bonePreview
    return preview &&
      preview.seek === this.playback.seeks &&
      preview.revision === this.document.revision
      ? preview.patch
      : undefined
  })

  /** The pose preview shown now (a pose posed with auto-key off), if any. */
  get posePatch(): PosePatch | undefined {
    return this.#posePatch
  }

  /**
   * Bone tracks are sampled at the playhead in Animate mode; Design mode shows the setup
   * pose (svg-bones.md, Editing).
   */
  readonly #boneTime: number | null = $derived(
    this.mode.mode === 'design' ? null : this.playback.currentTime,
  )

  /**
   * The document as it looks at the playhead: every animated property sampled and the bone
   * matrices folded into the attached parts (`displayProjectAt`, shared with the exports).
   */
  readonly displayProject: Project = $derived.by(() =>
    displayProjectAt(this.document.project, this.playback.currentTime, this.#posePatch, {
      setupPose: this.#boneTime === null,
    }),
  )

  /** The selected bone, or null. */
  readonly selectedBone: Bone | null = $derived.by(() => {
    const id = this.selection.selectedBoneId
    return (id !== null && this.document.project.bones?.[id]) || null
  })

  /** Every bone's local values as shown (pose preview and IK included). */
  readonly displayedPose: Pose = $derived.by(() => {
    const project = this.document.project
    return project.bones ? poseAt(project, this.#boneTime, this.#posePatch) : {}
  })

  /** Every bone in the displayed pose at the playhead, parents first. */
  readonly displayedBones: DisplayedBone[] = $derived.by(() => {
    const project = this.document.project
    if (!project.bones) return []
    const pose = this.displayedPose
    const world = boneWorldMatrices(project, pose)
    const stretched = stretchedMatrices(world, pose)
    const targets = new Set(validIk(project).map((constraint) => constraint.targetId))
    const driven = ikBoneIds(project)
    return [...world].map(([id, matrix]) => ({
      id,
      origin: { x: matrix.e, y: matrix.f },
      tip: applyMatrix(stretched.get(id)!, { x: project.bones![id].length, y: 0 }),
      world: matrix,
      ikTarget: targets.has(id),
      inIk: driven.has(id),
    }))
  })

  /**
   * Shows bone values at the playhead without writing them; merged with a live preview.
   * The first preview after auto-key changed says the pose is not saved.
   */
  previewBones(patch: PosePatch): void {
    const merged: PosePatch = { ...this.#posePatch }
    for (const [id, values] of Object.entries(patch)) merged[id] = { ...merged[id], ...values }
    const { revision } = this.document
    this.bonePreview = { seek: this.playback.seeks, revision, patch: merged }
    if (!this.timeline.poseNoticeShown) {
      this.timeline.poseNoticeShown = true
      this.showToast(msg('bones.poseNotSaved'))
    }
  }

  /** The selection, keyframe selection, node editing and playhead, where they still exist. */
  keepViewState(previous: Project): void {
    const { selection: chosen, timeline, nodeEdit, playback } = this
    const { project } = this.document
    const layers = chosen.selectedIds.filter((id) => project.nodes[id])
    if (layers.length !== chosen.selectedIds.length) chosen.selectedIds = layers
    if (chosen.selectedBoneId !== null && !project.bones?.[chosen.selectedBoneId])
      chosen.selectedBoneId = null
    const keys = new Set(project.tracks.flatMap((track) => track.keyframes.map((key) => key.id)))
    const keptKeys = timeline.selectedKeyframeIds.filter((id) => keys.has(id))
    if (keptKeys.length !== timeline.selectedKeyframeIds.length) timeline.selectKeyframes(keptKeys)
    // a point is selected by its number, which names another one once the path has more or fewer
    const points = (id: NodeId, { nodes } = project) =>
      nodes[id]?.type === 'path' ? nodes[id].d.match(/[a-df-y]/gi)?.length : NaN
    const kept = nodeEdit.selected.filter(({ nodeId: id }) => points(id) === points(id, previous))
    if (kept.length !== nodeEdit.selected.length) nodeEdit.select(kept)
    if (playback.currentTime > project.duration) playback.seek(project.duration)
  }

  /**
   * Switches the interface language live. The dictionary is fetched first, so the
   * editor never shows two languages; a failed fetch keeps the current one.
   */
  async setLang(lang: string): Promise<void> {
    this.requestedLang = lang
    try {
      await loadLocale(lang)
    } catch {
      return
    }
    if (this.requestedLang === lang) this.lang = lang
  }

  t = (key: string, vars: TranslationVars = {}): string => translate(this.locale, key, vars)

  translateMessage = (message: TranslationMessage): string => this.t(message.key, message.vars)

  /** One toast through the editors' shared toast; notices raised together are one per line
   * (docs/spec/shell.md, One editor toast). Any layer can raise one without a component. */
  showToasts(messages: Array<string | TranslationMessage>, kind: 'info' | 'error' = 'info'): void {
    const lines = messages
      .map((message) => (typeof message === 'string' ? message : this.translateMessage(message)))
      .filter(Boolean)
    if (lines.length > 0) showToast(lines.join('\n'), kind)
  }

  showToast(
    message: string | TranslationMessage,
    kind: 'info' | 'error' = 'info',
    action?: { label: string; onClick: () => void },
    /** how long it shows, in ms, instead of its kind's time (a long job's Cancel) */
    duration?: number,
  ): void {
    if (!action) return this.showToasts([message], kind)
    showToast(
      typeof message === 'string' ? message : this.translateMessage(message),
      kind,
      undefined,
      { action, ...(duration !== undefined ? { duration } : {}) },
    )
  }
}

const EDITOR_KEY = Symbol('gladoffice-svg')

/** The context map that hands an editor to a component tree (`mount`, `render`). */
export function editorContext(editor: Editor): Map<unknown, unknown> {
  return new Map([[EDITOR_KEY, editor]])
}

export function setEditor(editor: Editor): void {
  setContext(EDITOR_KEY, editor)
}

/** The editor of the tab this component belongs to. */
export function getEditor(): Editor {
  const editor = getContext<Editor | undefined>(EDITOR_KEY)
  if (!editor) throw new Error('No SVG editor in this component tree.')
  return editor
}
