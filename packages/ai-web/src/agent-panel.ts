// SPDX-License-Identifier: Apache-2.0
import type { AgentToolCall, ToolExecution } from '@gladoffice/agent-core'
import type {
  AgentProgress,
  AgentTrackPort,
  AgentTrackState,
  DestructiveKind,
  DestructiveUnit,
} from '@gladoffice/platform'
import type {
  AgentDisplayEntry,
  AgentSession,
  AgentSessionAttachment,
  AgentSessionSnapshot,
} from './agent-session'
import { DECLINED_OUTPUT, NOT_COMPLETED_SUMMARY } from './agent-skill'
import { stripBidiControls } from './agent-panel-markdown'
import { REVIEW_STEP, type AgentStyleChoice } from './agent-review'
import type { AgentPanelKey, AgentPanelStrings } from './agent-panel-strings'
import type { ProviderErrorKind } from './client'
import { getReview, isDesktopAi, setReview } from './settings'
import {
  agentAttachmentEnglish,
  attachmentErrorMessage,
  type AgentAttachmentStrings,
} from './agent-attachments-strings'
import type { AgentAttachmentErrorCode } from './agent-attachments'
import type { AgentPanelQueueStrings } from './agent-panel-queue-strings'
import type {
  AgentPanelEditQueuePort,
  AgentPanelEditQueueSnapshot,
  AgentPanelPreparedBatch,
} from './agent-panel-queue'

/** Model-facing instruction behind the dock's Continue; the transcript shows its label. */
export const AGENT_CONTINUE_INSTRUCTION =
  'Continue the current task using the existing conversation and document state. Finish only the outstanding work. Do not repeat edits or steps that are already complete.'

export interface AgentPanelQueueItem {
  id: string
  /** Editor-owned handle captured before composer focus, never a live-selection lookup. */
  selectionId: string
  summary: string
  prompt?: string
}
export interface AgentPanelPreset {
  id: string
  label: string
  prompt: string
}
export type AgentPanelNotice =
  | 'undone'
  | 'undonePartly'
  | 'undoConflict'
  | 'undoExpired'
  | 'requestFailed'
  | 'attachmentFailed'
  | 'actionFailed'
export interface AgentPanelModelOptions {
  editQueue?: { port: AgentPanelEditQueuePort; confirmClear?: (count: number) => Promise<boolean> }
  /** Registers explicit local files with the host's trusted attachment resolver. */
  prepareAttachments?: (files: readonly File[]) => Promise<readonly AgentSessionAttachment[]>
  /** Tell the editor to drop a captured selection the composer no longer holds. */
  releaseSelection?: (selectionId: string) => void
  /** Drop an attachment once no draft, pending Send or last prompt holds it. */
  releaseAttachment?: (id: string) => void
  /** The session's opt-in to on-device text recognition for attachments; off at first. */
  ocr?: { set(enabled: boolean): void }
  /** The editor's "Track AI edits as revisions" state (Docs). */
  track?: AgentTrackPort
  /**
   * The document was opened from a file, not created here: the dock shows a one-line
   * hint, before the first Send, that a file's text can carry instructions (docs/spec/ai.md).
   */
  fromFile?: () => boolean
  /**
   * Stop the tab's long-form write the way its own Stop does, so the user keeps or
   * discards the partial text (Docs); true when a write was stopped.
   */
  stopWriter?: () => boolean
  /**
   * A visual editor (Design, Website & App, Slides): the composer offers Style and Review
   * before finishing (docs/spec/ai-panel-runtime-ui.md, Style and Review before finishing).
   */
  visual?: boolean
}
export interface AgentPanelSnapshot {
  session: AgentSessionSnapshot
  draft: string
  queue: readonly AgentPanelQueueItem[]
  activeId: string | null
  attachments: readonly AgentSessionAttachment[]
  submitting: boolean
  preparingAttachments: boolean
  undoPending: boolean
  notice: AgentPanelNotice | null
  canAttach: boolean
  hasLastRequest: boolean
  disposed: boolean
  editQueue: AgentPanelEditQueueSnapshot | null
  queuePending: boolean
  queuePreparing: boolean
  queueCanceled: boolean
  queueError: boolean
  canClearQueue: boolean
  /** The host offers on-device OCR for attachments. */
  canOcr: boolean
  ocrEnabled: boolean
  /** Why the last attachment failed, when it was a registry refusal. */
  attachmentError: AgentAttachmentErrorCode | null
  /** The editor's track state; null when the editor offers no toggle. */
  track: AgentTrackState | null
  /** Show the hint about instructions inside files (a document opened from a file). */
  fileHint: boolean
  /** The style the user chose for this conversation; null without one or outside a visual editor. */
  style: AgentStyleChoice | null
  /** Review before finishing in a visual editor; null elsewhere. */
  review: boolean | null
}
/** A host's composer tool button (docs/spec/ai-panel-runtime-ui.md, Composer tool buttons). */
export interface AgentPanelAction {
  readonly id: string
  readonly label: string
  /** Trusted SVG markup from the host's own icon set, never from a document or a model. */
  readonly icon: string
  readonly title?: string
  /** A mode the button toggles is on (`aria-pressed`); absent for a plain action. */
  readonly pressed?: boolean
  run(): void
}
export interface AgentPanelProps {
  model: AgentPanelModel
  strings: AgentPanelStrings
  queueStrings: AgentPanelQueueStrings
  /** Localized attachment reasons and the OCR toggle label; English when absent. */
  attachmentStrings?: AgentAttachmentStrings
  lang: string
  theme: 'light' | 'dark'
  presets?: readonly AgentPanelPreset[]
  /** Increment only for an explicit user action that opens/focuses this panel. */
  focusRequest?: number
  spellcheck?: boolean
  /** Whether the configured model reads pictures (docs/spec/ai.md, Pictures); true when absent. */
  pictures?: boolean
  /**
   * Whether the panel draws its own heading and close button (the default); the shell's dock
   * has its own head with the title and the tabs (docs/spec/shell.md, Agent dock). Escape in
   * an idle composer still calls `onClose`.
   */
  heading?: boolean
  onClose?: () => void
  /** Follow a trusted citation link (docnav://, sheetnav:// or pagenav://) in the tab's editor. */
  onNavigate?: (href: string) => void
  /** Open the host's style picker (a visual editor); it answers with `model.setStyle`. */
  onChooseStyle?: () => void
  /** The host's composer tool buttons, shown after Attach; pressing one never sends. */
  actions?: readonly AgentPanelAction[]
}
/** The panel string that says what a destructive call would do. */
export const CONFIRM_KEYS: Record<DestructiveKind, AgentPanelKey> = {
  'delete-sheets': 'confirmDeleteSheets',
  'delete-pages': 'confirmDeletePages',
  'delete-slides': 'confirmDeleteSlides',
  'delete-rows': 'confirmDeleteRows',
  'delete-columns': 'confirmDeleteColumns',
  'delete-cells': 'confirmDeleteCells',
  'overwrite-cells': 'confirmOverwriteCells',
  'delete-content': 'confirmDeleteContent',
  'replace-document': 'confirmReplaceDocument',
  redact: 'confirmRedact',
  'flatten-form': 'confirmFlattenForm',
  compress: 'confirmCompress',
  'close-discard': 'confirmCloseDiscard',
  'overwrite-file': 'confirmOverwriteFile',
  'use-other-tab': 'confirmUseOtherTab',
  'generate-picture': 'confirmGeneratePicture',
  'change-picture': 'confirmChangePicture',
}
/** The wording of a `delete-content` notice that says what it counts. */
export const CONFIRM_UNIT_KEYS: Record<DestructiveUnit, AgentPanelKey> = {
  paragraphs: 'confirmDeleteParagraphs',
  lines: 'confirmDeleteLines',
  bars: 'confirmDeleteBars',
  elements: 'confirmDeleteElements',
  seconds: 'confirmDeleteSeconds',
}
/** The wording when the notice names what it acts on (PDF pages, redacted phrases). */
export const CONFIRM_NAMED_KEYS: Partial<Record<DestructiveKind, AgentPanelKey>> = {
  'delete-pages': 'confirmDeletePagesNamed',
  redact: 'confirmRedactNamed',
}
/** A tool name as the model sees it: the dock never shows one. */
const RAW_TOOL_NAME = /^[a-z][a-z0-9]*(_[a-z0-9]+)+$/
/** Workspace calls that write a file (an export read "Looked at the document"). */
const FILE_WRITES = new Set(['document_save', 'document_save_as', 'document_export'])
/**
 * The activity row of a tool call, in the panel's language: the editor's own summary
 * of what it did, or a plain description of the step when it gave none (a raw tool
 * name or a dock-side refusal).
 */
export function agentStepLabel(
  row: { call: AgentToolCall; execution?: ToolExecution; progress?: AgentProgress },
  t: (key: AgentPanelKey, values?: Record<string, string>) => string,
  number: (value: number) => string,
): string {
  const { execution, progress } = row
  if (row.call.name === REVIEW_STEP) return t('stepReview')
  if (!execution)
    return progress?.total
      ? t('stepProgress', {
          done: number(Math.min(progress.done ?? 0, progress.total)),
          total: number(progress.total),
        })
      : t('stepRunning')
  if (execution.output === DECLINED_OUTPUT) return t('stepDeclined')
  if (execution.summary === NOT_COMPLETED_SUMMARY) return t('stepNotCompleted')
  const summary = execution.summary.trim()
  if (summary && summary !== row.call.name && !RAW_TOOL_NAME.test(summary)) return summary
  if (!execution.isError && FILE_WRITES.has(row.call.name)) return t('stepFile')
  return t(execution.isError ? 'toolFailed' : execution.mutated ? 'stepChanged' : 'stepRead')
}
/** The transcript index of a failure note after the last user message (Retry's), or -1. */
export function lastFailedNote(messages: readonly AgentDisplayEntry[]): number {
  for (let i = messages.length - 1; i >= 0; i--) {
    const entry = messages[i]!
    if (entry.role === 'user') return -1
    if (entry.role === 'note' && entry.note === 'failed') return i
  }
  return -1
}
/** The model's summary of a folded conversation without its header line; '' when none. */
export function foldedSummary(messages: AgentSessionSnapshot['messages']): string {
  const first = messages[0]
  return first?.role === 'user' && first.text.startsWith('[Summary of earlier conversation')
    ? stripBidiControls(first.text.replace(/^\[[^\]\n]*\]\n?/, ''))
    : ''
}
/** The final line of a run that ended without a text answer: what it changed, or nothing. */
export function agentFinalSummary(
  changes: readonly string[],
  t: (key: AgentPanelKey, values?: Record<string, string>) => string,
  number: (value: number) => string,
): string {
  if (!changes.length) return t('finalNoChanges')
  const shown = changes.slice(0, 5).join('; ')
  return t('finalChanges', {
    count: number(changes.length),
    list: changes.length > 5 ? `${shown}; …` : shown,
  })
}
/** The run's own entries in the transcript said something (an answer or a step). */
const runSaid = (entries: readonly AgentDisplayEntry[] | undefined, runId: string) =>
  !!entries?.some((entry) => entry.runId === runId && entry.role === 'assistant')

type SendInput = Parameters<AgentSession['send']>[0]
const cloneAttachment = (item: AgentSessionAttachment): AgentSessionAttachment => ({
  ...item,
  ...(item.image ? { image: { ...item.image } } : {}),
})
/**
 * The panel message for a session error: localized per provider failure kind. The desktop
 * app sends requests itself, so its unreachable provider is never a CORS matter.
 */
export function agentPanelErrorKey(
  kind: ProviderErrorKind | null | undefined,
  desktop = isDesktopAi(),
): AgentPanelKey {
  if (kind === 'network' && desktop) return 'providerUnreachableDesktop'
  return kind ? PROVIDER_ERROR_KEYS[kind] : 'actionFailed'
}
const PROVIDER_ERROR_KEYS: Record<ProviderErrorKind, AgentPanelKey> = {
  unauthorized: 'providerUnauthorized',
  'rate-limit': 'providerRateLimited',
  network: 'providerUnreachable',
  endpoint: 'providerError',
}
/** What the status line says while the model shows no text yet. */
export const PHASE_TEXT = {
  thinking: 'phaseThinking',
  'tool-input': 'phaseWritingStep',
  waiting: 'phaseWaiting',
} as const satisfies Record<string, AgentPanelKey>
export function agentPanelBusy(status: AgentSessionSnapshot['status']): boolean {
  return ['preparing', 'running', 'stopping'].includes(status)
}

/** UI state only. Execution, provider authority, transcripts and undo stay in AgentSession. */
export function createAgentPanelModel(session: AgentSession, options: AgentPanelModelOptions = {}) {
  const fromFile = () => {
    try {
      return !!options.fromFile?.()
    } catch {
      return false
    }
  }
  let state: AgentPanelSnapshot = {
    session: session.snapshot,
    draft: '',
    queue: [],
    activeId: null,
    attachments: [],
    submitting: false,
    preparingAttachments: false,
    undoPending: false,
    notice: null,
    canAttach: !!options.prepareAttachments,
    hasLastRequest: false,
    disposed: false,
    editQueue: options.editQueue?.port.snapshot ?? null,
    queuePending: false,
    queuePreparing: false,
    queueCanceled: false,
    queueError: false,
    canClearQueue: !!options.editQueue?.confirmClear,
    canOcr: !!options.ocr,
    ocrEnabled: false,
    attachmentError: null,
    track: options.track?.snapshot ?? null,
    fileHint: fromFile(),
    style: null,
    review: options.visual ? true : null,
  }
  const listeners = new Set<(snapshot: AgentPanelSnapshot) => void>()
  // the stored Review before finishing setting; the user's own change wins over a late read
  let reviewChosen = false
  if (options.visual)
    void getReview().then(
      (on) => {
        if (!reviewChosen) emit({ review: on })
      },
      () => {},
    )
  let actionGeneration = 0
  let draftVersion = 0
  let attachmentVersion = 0
  let attachmentTask = 0
  let lastRequest: SendInput | null = null
  let lastSelection: AgentPanelQueueItem | null = null
  let sendingAttachments: readonly AgentSessionAttachment[] = []
  let pending: {
    input: SendInput
    draftVersion: number
    attachmentVersion: number
    selected: AgentPanelQueueItem | null
    beforeRunId: string | null
    accepted: boolean
    batch?: AgentPanelPreparedBatch
    consumption?: Promise<void>
  } | null = null
  let heldAttachments = new Set<string>()
  function emit(next: Partial<AgentPanelSnapshot> = {}) {
    if (state.disposed) return
    state = { ...state, ...next }
    releaseAttachments()
    for (const listener of listeners) listener(state)
  }
  /** A queued Send holds its files before prepareBatch has returned an input. */
  function releaseAttachments() {
    const held = new Set(
      [...state.attachments, ...sendingAttachments, ...(lastRequest?.attachments ?? [])].map(
        (item) => item.id,
      ),
    )
    for (const id of heldAttachments) {
      if (held.has(id)) continue
      try {
        options.releaseAttachment?.(id)
      } catch {
        /* The registry is closed with its session. */
      }
    }
    heldAttachments = held
  }
  function acceptPending() {
    if (!pending || pending.accepted || state.disposed) return
    pending.accepted = true
    if (pending.batch) {
      const batch = pending.batch
      try {
        pending.consumption = Promise.resolve(options.editQueue!.port.consume(batch.id)).catch(
          () => {
            emit({ queueError: true })
          },
        )
      } catch {
        emit({ queueError: true })
      }
      if (attachmentVersion === pending.attachmentVersion) emit({ attachments: [] })
      return
    }
    lastRequest = pending.input
    lastSelection = pending.selected
    const consumed = pending.selected?.id
    const sameDraft = draftVersion === pending.draftVersion
    const keepSelected = !sameDraft && state.activeId === consumed
    emit({
      hasLastRequest: true,
      ...(sameDraft ? { draft: '' } : {}),
      ...(sameDraft && attachmentVersion === pending.attachmentVersion ? { attachments: [] } : {}),
      ...(consumed && !keepSelected
        ? {
            queue: state.queue.filter((item) => item.id !== consumed),
            activeId: state.activeId === consumed ? null : state.activeId,
          }
        : {}),
    })
  }
  const unsubscribe = session.subscribe((snapshot) => {
    emit({ session: snapshot })
    if (pending && snapshot.status === 'running' && snapshot.runId !== pending.beforeRunId)
      acceptPending()
  })
  const unsubscribeQueue = options.editQueue?.port.subscribe((snapshot) => {
    emit({ editQueue: snapshot })
  })
  const unsubscribeTrack = options.track?.subscribe((track) => {
    emit({ track: { ...track } })
  })
  /** A failed Send that said nothing gives the composer its text back, when it is empty. */
  const keepDraft = (input: SendInput, runId: string) => {
    if (
      state.disposed ||
      state.draft ||
      state.attachments.length ||
      runSaid(state.session.displayMessages, runId) ||
      state.session.tools.length
    )
      return
    draftVersion++
    attachmentVersion++
    emit({ draft: input.text, attachments: (input.attachments ?? []).map(cloneAttachment) })
  }
  const release = (items: readonly AgentPanelQueueItem[]) => {
    for (const item of items) {
      try {
        options.releaseSelection?.(item.selectionId)
      } catch {
        /* The editor bounds its own capture map. */
      }
    }
  }
  /** What a visual editor's Send carries: the chosen style and Review before finishing. */
  const visualInput = (): Pick<SendInput, 'style' | 'review'> =>
    options.visual
      ? { ...(state.style ? { style: { ...state.style } } : {}), review: state.review !== false }
      : {}
  /** Another action is in flight, a run is active, or the panel has closed. */
  const blocked = () =>
    state.disposed ||
    state.submitting ||
    state.queuePending ||
    state.undoPending ||
    agentPanelBusy(state.session.status) ||
    state.session.status === 'disposed'
  async function queueAction(action: () => void | Promise<void>) {
    if (blocked()) return
    emit({ queuePending: true, queueError: false })
    try {
      await action()
    } catch {
      emit({ queueError: true })
    } finally {
      emit({ queuePending: false })
    }
  }
  const model = {
    get snapshot() {
      return state
    },
    subscribe(listener: (snapshot: AgentPanelSnapshot) => void) {
      listeners.add(listener)
      listener(state)
      return () => {
        listeners.delete(listener)
      }
    },
    setDraft(draft: string) {
      draftVersion++
      emit({ draft, notice: null })
    },
    enqueue(item: AgentPanelQueueItem) {
      if (!item.id || !item.selectionId || state.queue.some((queued) => queued.id === item.id))
        return
      emit({ queue: [...state.queue, { ...item }] })
    },
    selectQueued(id: string) {
      if (state.submitting || agentPanelBusy(state.session.status)) return
      const item = state.queue.find((queued) => queued.id === id)
      if (!item) return
      draftVersion++
      emit({
        activeId: id,
        ...(item.prompt !== undefined ? { draft: item.prompt } : {}),
        notice: null,
      })
    },
    removeQueued(id: string) {
      if (state.submitting || agentPanelBusy(state.session.status)) return
      release(state.queue.filter((item) => item.id === id))
      emit({
        queue: state.queue.filter((item) => item.id !== id),
        activeId: state.activeId === id ? null : state.activeId,
      })
    },
    clearSelection() {
      emit({ activeId: null })
    },
    applyPreset(preset: AgentPanelPreset) {
      model.setDraft(preset.prompt)
    },
    addAttachments(attachments: readonly AgentSessionAttachment[]) {
      attachmentVersion++
      const ids = new Set(state.attachments.map((item) => item.id))
      const added = attachments
        .filter((item) => item.id && !ids.has(item.id) && !!ids.add(item.id))
        .map(cloneAttachment)
      emit({ attachments: [...state.attachments, ...added], notice: null })
    },
    /** Explicit user choice; sampled by the host's registry at registration and Send. */
    setOcr(enabled: boolean) {
      if (state.disposed || !options.ocr) return
      options.ocr.set(enabled)
      emit({ ocrEnabled: enabled, attachmentError: null })
    },
    /** The style chosen in the host's picker, or null to clear it (a visual editor only). */
    setStyle(style: AgentStyleChoice | null) {
      if (state.disposed || !options.visual) return
      emit({ style: style ? { id: style.id, name: style.name } : null })
    },
    /** Review before finishing: the user's choice, stored for this browser. */
    setReview(on: boolean) {
      if (state.disposed || !options.visual) return
      reviewChosen = true
      emit({ review: on })
      void setReview(on).catch(() => {})
    },
    /** The user's per-tab choice; a forcing document keeps tracking on. */
    setTrack(track: boolean) {
      if (state.disposed || !options.track || (state.track?.forced && !track)) return
      options.track.set(track)
    },
    removeAttachment(id: string) {
      attachmentVersion++
      emit({ attachments: state.attachments.filter((item) => item.id !== id) })
    },
    async prepareAttachments(files: readonly File[]) {
      if (
        state.disposed ||
        state.preparingAttachments ||
        !state.session.access.available ||
        !options.prepareAttachments ||
        !files.length
      )
        return
      const task = ++attachmentTask
      emit({ preparingAttachments: true, notice: null, attachmentError: null })
      try {
        const attachments = await options.prepareAttachments(files)
        if (!state.disposed && task === attachmentTask) model.addAttachments(attachments)
      } catch (error) {
        if (!state.disposed && task === attachmentTask)
          emit({
            notice: 'attachmentFailed',
            attachmentError:
              attachmentErrorMessage(error, agentAttachmentEnglish) !== null
                ? ((error as { code: AgentAttachmentErrorCode }).code ?? null)
                : null,
          })
      } finally {
        if (!state.disposed && task === attachmentTask) emit({ preparingAttachments: false })
      }
    },
    /** One atomic composer update after the trusted launcher validates its capture. */
    composeLaunch(input: { selection?: AgentPanelQueueItem; draft?: string }): boolean {
      if (blocked() || state.preparingAttachments || !state.session.access.available) return false
      const selection = input.selection
      if (selection && (!selection.id || !selection.selectionId)) return false
      if (input.draft !== undefined) draftVersion++
      emit({
        ...(selection
          ? {
              queue: [...state.queue.filter((item) => item.id !== selection.id), { ...selection }],
              activeId: selection.id,
            }
          : { activeId: null }),
        ...(input.draft !== undefined ? { draft: input.draft } : {}),
        notice: null,
      })
      return true
    },
    /** Explicit host preset action; unrelated composer work is never consumed. */
    /** `displayText` and inline picture `attachments`: an annotated page (ai.md, Annotate for AI). */
    async sendPreset(
      input: Pick<SendInput, 'text' | 'selectionId' | 'displayText' | 'attachments'>,
    ) {
      if (blocked() || state.preparingAttachments || !state.session.access.available)
        return undefined
      emit({ submitting: true, notice: null })
      try {
        const result = await session.send({
          text: input.text,
          ...(input.selectionId ? { selectionId: input.selectionId } : {}),
          ...(input.displayText ? { displayText: input.displayText } : {}),
          ...(input.attachments?.length ? { attachments: input.attachments } : {}),
          ...visualInput(),
        })
        if (!result.accepted) emit({ notice: 'requestFailed' })
        return result
      } catch {
        emit({ notice: 'requestFailed' })
        return undefined
      } finally {
        emit({ submitting: false })
      }
    },
    async send(retry = false) {
      if (
        blocked() ||
        state.preparingAttachments ||
        !state.session.access.available ||
        !state.draft.trim()
      )
        return
      const selected = state.queue.find((item) => item.id === state.activeId) ?? null
      const input: SendInput = {
        text: state.draft.trim(),
        ...(selected ? { selectionId: selected.selectionId } : {}),
        attachments: state.attachments.map(cloneAttachment),
        ...(retry ? { retries: true } : {}),
        ...visualInput(),
      }
      pending = {
        input,
        selected,
        draftVersion,
        attachmentVersion,
        beforeRunId: state.session.runId,
        accepted: false,
      }
      sendingAttachments = input.attachments ?? []
      emit({ submitting: true, notice: null })
      try {
        const result = await session.send(input)
        if (state.disposed) return
        if (result.accepted) acceptPending()
        if (!result.accepted) emit({ notice: 'requestFailed' })
        else if (result.outcome === 'error') keepDraft(input, result.runId)
      } catch {
        emit({ notice: 'requestFailed' })
      } finally {
        pending = null
        sendingAttachments = []
        emit({ submitting: false })
      }
    },
    async locateEditQueue(id: string) {
      if (!state.editQueue?.items.some((item) => item.id === id && item.live)) return
      await queueAction(() => options.editQueue!.port.locate(id))
    },
    async editQueueInstruction(id: string, instruction: string) {
      const next = instruction.trim()
      if (
        !next ||
        !state.editQueue?.items.some((item) => item.id === id) ||
        next.length > state.editQueue.maxInstructionLength
      )
        return
      await queueAction(() => options.editQueue!.port.editInstruction(id, next))
    },
    async removeEditQueue(id: string) {
      if (!state.editQueue?.items.some((item) => item.id === id)) return
      await queueAction(() => options.editQueue!.port.remove(id))
    },
    async clearEditQueue() {
      const port = options.editQueue?.port
      const confirm = options.editQueue?.confirmClear
      if (!port || !confirm || !state.editQueue?.items.length || blocked()) return
      const ownGeneration = actionGeneration
      const before = JSON.stringify(state.editQueue)
      const count = state.editQueue.items.length
      await queueAction(async () => {
        if (!(await confirm(count))) return
        if (
          state.disposed ||
          ownGeneration !== actionGeneration ||
          agentPanelBusy(state.session.status) ||
          JSON.stringify(state.editQueue) !== before
        )
          return
        await port.clear()
      })
    },
    async sendEditQueue() {
      const port = options.editQueue?.port
      if (
        !port ||
        blocked() ||
        state.preparingAttachments ||
        !state.session.access.available ||
        !state.editQueue?.items.some((item) => item.live)
      )
        return
      const attachments = state.attachments.map(cloneAttachment)
      const filesVersion = attachmentVersion
      const ownGeneration = actionGeneration
      const accessGeneration = state.session.access.generation
      sendingAttachments = attachments
      emit({
        queuePending: true,
        queuePreparing: true,
        queueCanceled: false,
        queueError: false,
        notice: null,
      })
      let batch: AgentPanelPreparedBatch | null = null
      try {
        batch = await port.prepareBatch()
        if (!batch) {
          emit({ queueError: true })
          return
        }
        if (
          state.disposed ||
          ownGeneration !== actionGeneration ||
          accessGeneration !== state.session.access.generation ||
          agentPanelBusy(state.session.status) ||
          !state.session.access.available
        )
          return
        const input: SendInput = {
          text: batch.instruction,
          displayText: batch.displayText,
          selectionId: batch.selectionId,
          attachments,
        }
        pending = {
          input,
          selected: null,
          draftVersion,
          attachmentVersion: filesVersion,
          beforeRunId: state.session.runId,
          accepted: false,
          batch,
        }
        emit({ submitting: true, queuePending: false, queuePreparing: false })
        const result = await session.send(input)
        if (result.accepted) acceptPending()
        else emit({ queueError: true })
        await pending?.consumption
      } catch {
        emit({ queueError: true })
      } finally {
        if (batch) {
          try {
            await port.releaseBatch(batch.id)
          } catch {
            emit({ queueError: true })
          }
        }
        pending = null
        sendingAttachments = []
        emit({
          submitting: false,
          queuePending: false,
          queuePreparing: false,
          queueCanceled: false,
        })
      }
    },
    /** Finish an answer that stopped at its turn or output limit; the user chose it. */
    async continueRun(displayText: string) {
      if (blocked() || !state.session.incomplete || !state.session.access.available) return
      emit({ submitting: true, notice: null })
      try {
        const result = await session.send({
          text: AGENT_CONTINUE_INSTRUCTION,
          displayText,
          continues: true,
        })
        if (!result.accepted) emit({ notice: 'requestFailed' })
      } catch {
        emit({ notice: 'requestFailed' })
      } finally {
        emit({ submitting: false })
      }
    },
    /** The user's Allow once (true) or Deny (false) for the waiting destructive call. */
    answerConfirm(allow: boolean) {
      const request = state.session.confirm
      if (state.disposed || !request) return
      session.confirm(request.id, allow)
    },
    /** Send the last request again after it failed; the user chose it. */
    async retry() {
      if (!lastRequest || blocked() || state.preparingAttachments) return
      model.restoreLastRequest()
      await model.send(true)
    },
    restoreLastRequest() {
      if (!lastRequest || agentPanelBusy(state.session.status) || state.submitting) return
      draftVersion++
      attachmentVersion++
      if (lastSelection && !state.queue.some((item) => item.id === lastSelection!.id))
        emit({ queue: [...state.queue, { ...lastSelection }] })
      emit({
        draft: lastRequest.text,
        attachments: (lastRequest.attachments ?? []).map(cloneAttachment),
        activeId: lastSelection?.id ?? null,
        notice: null,
      })
    },
    /**
     * Start a new conversation: stop an active run, clear the session, then release the
     * composer's captured selections. The unsent draft and attachments are kept.
     */
    async newChat(): Promise<boolean> {
      if (state.disposed) return false
      actionGeneration++
      if (state.queuePreparing) emit({ queueCanceled: true })
      try {
        if (agentPanelBusy(state.session.status)) await session.stop()
        if (state.disposed || !(await session.clear())) return false
      } catch {
        emit({ notice: 'actionFailed' })
        return false
      }
      if (state.disposed) return true
      const queued = state.queue
      lastRequest = null
      lastSelection = null
      emit({ queue: [], activeId: null, hasLastRequest: false, notice: null, style: null })
      release(queued)
      return true
    },
    async deactivate() {
      actionGeneration++
      if (state.queuePreparing) emit({ queueCanceled: true })
      try {
        await session.deactivate()
      } catch {
        emit({ notice: 'actionFailed' })
      }
    },
    async stop() {
      actionGeneration++
      if (state.queuePreparing) {
        emit({ queueCanceled: true })
        return
      }
      if (state.disposed || !['preparing', 'running'].includes(state.session.status)) return
      // a long-form write stops like its own Stop: the user keeps or discards its text
      try {
        if (options.stopWriter?.()) return
      } catch {
        /* Stop the run instead. */
      }
      try {
        await session.stop()
      } catch {
        emit({ notice: 'actionFailed' })
      }
    },
    /** a control beside the panel was refused by the editor (true), or did its work */
    refused(refused: boolean) {
      if (refused || state.notice === 'actionFailed')
        emit({ notice: refused ? 'actionFailed' : null })
    },
    async undo(runId: string) {
      if (
        state.disposed ||
        state.undoPending ||
        state.submitting ||
        agentPanelBusy(state.session.status) ||
        state.session.status === 'disposed'
      )
        return
      emit({ undoPending: true, notice: null })
      try {
        const result = await session.undo(runId)
        if (!result.ok) {
          emit({ notice: 'actionFailed' })
          return
        }
        const notice = {
          undone: 'undone',
          partial: 'undonePartly',
          'not-latest': 'undoConflict',
          gone: 'undoExpired',
        } as const
        emit({ notice: notice[result.value] })
      } catch {
        emit({ notice: 'actionFailed' })
      } finally {
        emit({ undoPending: false })
      }
    },
    dispose() {
      if (state.disposed) return
      actionGeneration++
      unsubscribe()
      unsubscribeQueue?.()
      unsubscribeTrack?.()
      attachmentTask++
      pending = null
      sendingAttachments = []
      lastRequest = null
      lastSelection = null
      state = { ...state, disposed: true, draft: '', attachments: [], queue: [], activeId: null }
      for (const listener of listeners) listener(state)
      listeners.clear()
    },
  }
  return model
}
export type AgentPanelModel = ReturnType<typeof createAgentPanelModel>
