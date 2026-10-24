// SPDX-License-Identifier: Apache-2.0
import type { AgentTrackPort, AgentTrackState, DestructiveKind } from '@gladoffice/platform'
import type { AgentSession, AgentSessionAttachment, AgentSessionSnapshot } from './agent-session'
import type { AgentPanelKey, AgentPanelStrings } from './agent-panel-strings'
import type { ProviderErrorKind } from './client'
import { isDesktopAi } from './settings'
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
  'undone' | 'undoConflict' | 'undoExpired' | 'requestFailed' | 'attachmentFailed' | 'actionFailed'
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
   * The document was opened from a file, not created here: the first Send shows a
   * one-line hint that a file's text can carry instructions (docs/spec/ai.md).
   */
  fromFile?: () => boolean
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
  onClose?: () => void
  /** Follow a trusted citation link (docnav://, sheetnav:// or pagenav://) in the tab's editor. */
  onNavigate?: (href: string) => void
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
}

type SendInput = Parameters<AgentSession['send']>[0]
const cloneAttachment = (item: AgentSessionAttachment): AgentSessionAttachment => ({
  ...item,
  ...(item.image ? { image: { ...item.image } } : {}),
})
export type AgentReplySegment = { text: string } | { label: string; href: string }
/**
 * Split an answer into plain text and trusted citation links, `[label](docnav://block/N)`
 * (Docs), `[label](sheetnav://Sheet!A1)` (Sheets) or `[label](pagenav://N)` (a one-based
 * page of a PDF or a design, a slide of a deck). Everything else stays text.
 */
export function agentReplySegments(text: string): AgentReplySegment[] {
  const segments: AgentReplySegment[] = []
  const link =
    /\[([^\]\n]{1,200})\]\(((?:docnav:\/\/block\/\d{1,6})|(?:pagenav:\/\/[1-9]\d{0,5})|(?:sheetnav:\/\/[^)\s]{1,200}))\)/g
  let last = 0
  for (const match of text.matchAll(link)) {
    if (match.index > last) segments.push({ text: text.slice(last, match.index) })
    segments.push({ label: match[1]!, href: match[2]! })
    last = match.index + match[0].length
  }
  if (last < text.length) segments.push({ text: text.slice(last) })
  return segments
}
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
export function agentPanelBusy(status: AgentSessionSnapshot['status']): boolean {
  return ['preparing', 'running', 'stopping'].includes(status)
}

/** UI state only. Execution, provider authority, transcripts and undo stay in AgentSession. */
export function createAgentPanelModel(session: AgentSession, options: AgentPanelModelOptions = {}) {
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
    fileHint: false,
  }
  const listeners = new Set<(snapshot: AgentPanelSnapshot) => void>()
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
  /** The file hint is shown once per tab, at its first Send. */
  let hinted = false
  function hintOnce() {
    if (hinted || state.disposed) return
    hinted = true
    try {
      if (options.fromFile?.()) emit({ fileHint: true })
    } catch {
      /* The hint is advisory. */
    }
  }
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
  const release = (items: readonly AgentPanelQueueItem[]) => {
    for (const item of items) {
      try {
        options.releaseSelection?.(item.selectionId)
      } catch {
        /* The editor bounds its own capture map. */
      }
    }
  }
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
      hintOnce()
      emit({ submitting: true, notice: null })
      try {
        const result = await session.send({
          text: input.text,
          ...(input.selectionId ? { selectionId: input.selectionId } : {}),
          ...(input.displayText ? { displayText: input.displayText } : {}),
          ...(input.attachments?.length ? { attachments: input.attachments } : {}),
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
    async send() {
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
      hintOnce()
      emit({ submitting: true, notice: null })
      try {
        const result = await session.send(input)
        if (state.disposed) return
        if (result.accepted) acceptPending()
        if (!result.accepted) emit({ notice: 'requestFailed' })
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
        hintOnce()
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
        const result = await session.send({ text: AGENT_CONTINUE_INSTRUCTION, displayText })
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
      emit({ queue: [], activeId: null, hasLastRequest: false, notice: null, fileHint: false })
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
      try {
        await session.stop()
      } catch {
        emit({ notice: 'actionFailed' })
      }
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
