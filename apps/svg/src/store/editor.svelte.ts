// SPDX-License-Identifier: Apache-2.0
import { getContext, setContext } from 'svelte'
import { nodeWithOverrides } from '../engine/apply'
import type { AnchorRef } from '../engine/path-edit'
import { sampleProject } from '../engine/sample'
import {
  loadLocale,
  resolveLocale,
  translate,
  type TranslationMessage,
  type TranslationVars,
} from '../i18n'
import { createBlankProject } from '../model/factories'
import type { NodeId, Project, SceneNode } from '../model/types'
import { prepareAnimationAwareCommand } from './animation-interceptor'
import type { Command } from './commands'

/**
 * The state of one SVG editor tab. `mountEditor` creates one per tab and hands
 * it to the components through Svelte context; nothing here is module-level, so
 * two tabs on one page never share a document, a selection or an undo history.
 */

export type ToolName =
  'select' | 'node' | 'hand' | 'rect' | 'ellipse' | 'line' | 'polygon' | 'pen' | 'text'
export type EditorMode = 'design' | 'animate'
export type ToastTone = 'warning' | 'error' | 'info'

/** One anchor of one path: the unit the Node tool selects. */
export interface AnchorSelection extends AnchorRef {
  nodeId: NodeId
}

export interface ToastMessage {
  id: number
  message: string | TranslationMessage
  tone: ToastTone
}

/** What the editor asks of the page it is mounted in. */
export interface EditorHost {
  /** Ask the shell to run a file command (Mod+S, Mod+Shift+S, Mod+O). */
  request(command: 'save' | 'save-as' | 'open'): void
  /** Save an export where the user picks; false when they closed the dialog. */
  exportFile(file: { name: string; bytes: Uint8Array; mimeType: string }): Promise<boolean>
  /** A file the user picks to read (Import Lottie); null when cancelled. */
  pickFile(accept: string[]): Promise<{ name: string; bytes: Uint8Array } | null>
  /** Opens a derived, unsaved document in a new tab; absent when the host cannot. */
  openNew?(file: { name: string; bytes: Uint8Array; mimeType: string }): void
}

const detachedHost: EditorHost = {
  request: () => undefined,
  exportFile: async () => false,
  pickFile: async () => null,
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)]
}

interface HistoryEntry {
  command: Command
  before: Project
  after: Project
  undoProject: Project
  /** Revision this entry leads to, and the one undoing it returns to. */
  revision: number
  previousRevision: number
}

export class DocumentState {
  readonly #editor: Editor
  project = $state.raw<Project>(createBlankProject())
  commandRevision = $state(0)
  /** Identifies the current position in the history, not how far it travelled. */
  historyRevision = $state(0)
  /** The `historyRevision` that was last written to disk. */
  savedRevision = $state(0)
  #undoStack = $state.raw<HistoryEntry[]>([])
  #redoStack = $state.raw<HistoryEntry[]>([])
  #revisionSequence = 0
  #reportedDirty = false
  /** Told whenever the dirty flag flips. */
  onDirty: ((dirty: boolean) => void) | null = null

  constructor(editor: Editor, project?: Project) {
    this.#editor = editor
    if (project) this.project = project
  }

  #notify(): void {
    const dirty = this.isDirty()
    if (dirty === this.#reportedDirty) return
    this.#reportedDirty = dirty
    this.onDirty?.(dirty)
  }

  execute(command: Command): void {
    const before = this.project
    const effectiveCommand = prepareAnimationAwareCommand(
      command,
      before,
      this.#editor.playback.currentTime,
      this.#editor.timeline.autoKey,
    )
    const after = effectiveCommand.apply(before)
    if (after === before) return

    const undoProject = effectiveCommand.invert(before)
    const previous = this.#undoStack.at(-1)
    const revision = ++this.#revisionSequence
    if (effectiveCommand.mergeKey && previous?.command.mergeKey === effectiveCommand.mergeKey) {
      this.#undoStack = [
        ...this.#undoStack.slice(0, -1),
        {
          command: effectiveCommand,
          before: previous.before,
          after,
          undoProject: previous.undoProject,
          revision,
          previousRevision: previous.previousRevision,
        },
      ]
    } else {
      this.#undoStack = [
        ...this.#undoStack,
        {
          command: effectiveCommand,
          before,
          after,
          undoProject,
          revision,
          previousRevision: this.historyRevision,
        },
      ]
    }
    this.#redoStack = []
    this.project = after
    this.commandRevision += 1
    this.historyRevision = revision
    this.#notify()
  }

  undo(): void {
    const entry = this.#undoStack.at(-1)
    if (!entry) return
    this.#undoStack = this.#undoStack.slice(0, -1)
    this.#redoStack = [...this.#redoStack, entry]
    this.project = entry.undoProject
    this.historyRevision = entry.previousRevision
    this.#notify()
  }

  redo(): void {
    const entry = this.#redoStack.at(-1)
    if (!entry) return
    this.#redoStack = this.#redoStack.slice(0, -1)
    this.#undoStack = [...this.#undoStack, entry]
    this.project = entry.after
    this.historyRevision = entry.revision
    this.#notify()
  }

  canUndo(): boolean {
    return this.#undoStack.length > 0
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
    this.#notify()
  }

  replaceProject(project: Project, resetHistory: boolean): void {
    const revision = ++this.#revisionSequence
    this.project = project
    this.historyRevision = revision
    if (resetHistory) {
      // A freshly loaded document starts clean.
      this.#undoStack = []
      this.#redoStack = []
      this.savedRevision = revision
    }
    this.#notify()
  }
}

export class SelectionState {
  selectedIds = $state.raw<NodeId[]>([])

  select(ids: NodeId[], additive = false): void {
    this.selectedIds = unique(additive ? [...this.selectedIds, ...ids] : ids)
  }

  clear(): void {
    this.selectedIds = []
  }
}

/**
 * Which half of the editor is on screen. This is UI state: it never reaches the
 * project file, and the state never infers it — the action that loads a
 * document decides (see `defaultModeForProject`).
 */
export class ModeState {
  mode = $state<EditorMode>('animate')

  setMode(mode: EditorMode): void {
    this.mode = mode
  }
}

export class PlaybackState {
  currentTime = $state(0)
  playing = $state(false)
  loop = $state(false)

  play(): void {
    this.playing = true
  }

  pause(): void {
    this.playing = false
  }

  seek(time: number): void {
    this.currentTime = Number.isFinite(time) ? Math.max(0, time) : 0
  }

  setLoop(loop: boolean): void {
    this.loop = loop
  }
}

export class TimelineState {
  autoKey = $state(false)
  selectedKeyframeIds = $state.raw<string[]>([])
  expandedNodeIds = $state.raw<NodeId[]>([])

  setAutoKey(enabled: boolean): void {
    this.autoKey = enabled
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
}

export class ToolState {
  active = $state<ToolName>('select')

  setTool(tool: ToolName): void {
    this.active = tool
  }
}

type FitViewport = () => { zoom: number; panX: number; panY: number } | null

export class ViewportState {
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

  zoomToFit(): void {
    const fitted = this.fitHandler?.() ?? { zoom: 0.8, panX: 0, panY: 0 }
    this.setViewport(fitted.zoom, fitted.panX, fitted.panY)
  }
}

/**
 * Transient notifications. Any layer can raise a toast without importing a
 * component; `components/Toasts` only renders them.
 */
export class ToastState {
  messages = $state.raw<ToastMessage[]>([])
  #sequence = 0

  add(messages: Array<string | TranslationMessage>, tone: ToastTone): void {
    const additions = messages
      .filter((message) => typeof message !== 'string' || Boolean(message))
      .map((message) => ({ id: ++this.#sequence, message, tone }))
    if (additions.length === 0) return
    this.messages = [...this.messages, ...additions]
  }

  dismiss(id: number): void {
    this.messages = this.messages.filter((message) => message.id !== id)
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
export class NodeEditState {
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

/** Layers copied with Ctrl+C, kept per tab. */
export interface ClipboardSnapshot {
  roots: NodeId[]
  nodes: Record<NodeId, SceneNode>
  parents: Record<NodeId, NodeId | null>
}

export class Editor {
  readonly document: DocumentState
  readonly selection = new SelectionState()
  readonly mode = new ModeState()
  readonly playback = new PlaybackState()
  readonly timeline = new TimelineState()
  readonly tool = new ToolState()
  readonly viewport = new ViewportState()
  readonly toasts = new ToastState()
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
  clipboard: ClipboardSnapshot | null = null
  pasteCount = 0

  constructor(options: { project?: Project; host?: EditorHost; keyTarget?: EventTarget } = {}) {
    this.document = new DocumentState(this, options.project)
    this.host = options.host ?? detachedHost
    this.keyTarget = options.keyTarget ?? new EventTarget()
  }

  /** The document as it looks at the playhead: every animated property sampled. */
  readonly displayProject: Project = $derived.by(() => {
    const project = this.document.project
    const overrides = sampleProject(project, this.playback.currentTime)
    if (overrides.size === 0) return project
    return {
      ...project,
      nodes: Object.fromEntries(
        Object.entries(project.nodes).map(([id, node]) => [
          id,
          nodeWithOverrides(node, overrides.get(id)),
        ]),
      ),
    }
  })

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

  showToasts(messages: Array<string | TranslationMessage>, tone: ToastTone = 'warning'): void {
    this.toasts.add(messages, tone)
  }

  showToast(message: string | TranslationMessage, tone: ToastTone = 'info'): void {
    this.toasts.add([message], tone)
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
