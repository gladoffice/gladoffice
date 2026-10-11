// SPDX-License-Identifier: Apache-2.0
import {
  AgentLoop,
  composeSkills,
  sanitizeAgentPayload,
  type AgentImage,
  type AgentMessage,
  type AgentRunResult,
  type AgentToolCall,
  type ToolExecution,
} from '@gladoffice/agent-core'
import type {
  AgentAccess,
  AgentContext,
  AgentErrorCode,
  AgentReceipt,
  AgentSurface,
  DocumentStamp,
  Reply,
  RunState,
  UndoRequest,
  UndoResult,
} from '@gladoffice/platform'
import { createSurfaceAgentSkill } from './agent-skill'
import {
  createAttachmentSkill,
  type AgentAttachmentCapture,
  type AgentAttachmentRegistry,
} from './agent-attachments'
import { createAgentTransport, providerFailureKind } from './agent-transport'
import type { ProviderErrorKind } from './client'
import {
  getAgentAccess,
  getConfiguration,
  onAgentAccessChange,
  type AgentAccessChangeReason,
} from './settings'

export interface AgentSessionAttachment {
  id: string
  name?: string
  image?: AgentImage
}
export interface AgentSessionSendInput {
  text: string
  /** UI-only echo; the model still receives text and the captured context. */
  displayText?: string
  selectionId?: string
  /** Reuse only this session's stored editor context; never refresh its authority at Send. */
  contextId?: string
  attachments?: AgentSessionAttachment[]
}
export interface AgentSessionRunResult {
  runId: string
  accepted: boolean
  outcome: 'finished' | 'canceled' | 'error' | 'indeterminate'
  text: string
  receipts: readonly AgentReceipt[]
  error: string | null
  /** Set when the provider request failed; the panel shows a localized message per kind. */
  errorKind?: ProviderErrorKind | null
}
export interface AgentSessionSnapshot {
  status: 'idle' | 'preparing' | 'running' | 'stopping' | 'indeterminate' | 'disposed'
  access: AgentAccess
  context: AgentContext | null
  messages: readonly AgentMessage[]
  /** UI projection with clean user echoes; never restored into model history. */
  displayMessages?: readonly AgentMessage[]
  receipts: readonly AgentReceipt[]
  current: DocumentStamp | null
  runId: string | null
  /** Current turn text; history receives the assistant only when that turn finishes. */
  text: string
  error: string | null
  /** Set when the provider request failed; null for every other error. */
  errorKind?: ProviderErrorKind | null
  tools: readonly { call: AgentToolCall; execution?: ToolExecution }[]
  undoneReceiptIds: readonly string[]
  /** The last run ended at its turn limit or the provider's output limit; Continue may finish it. */
  incomplete?: boolean
}
export interface AgentSession {
  readonly snapshot: AgentSessionSnapshot
  subscribe(listener: (snapshot: AgentSessionSnapshot) => void): () => void
  inspect(options?: { selectionId?: string }): Promise<Reply<AgentContext>>
  send(input: AgentSessionSendInput): Promise<AgentSessionRunResult>
  stop(): Promise<void>
  deactivate(): Promise<void>
  dispose(): Promise<void>
  reconcile(): Promise<void>
  undo(target: UndoRequest['target']): Promise<Reply<UndoResult>>
  /**
   * New chat: drop the conversation and the stored context; receipts stay undoable.
   * Refused (false) while a run, undo or reconciliation is pending or uncertain.
   */
  clear(): Promise<boolean>
  /**
   * The bytes of a file the user attached to the active run, for an editor tool the
   * shell host has authorized (docs/spec/workspace-agent-host.md, Run attachments).
   */
  readAttachmentFile(
    runId: string,
    attachmentId: string,
    accept: readonly string[],
  ): Promise<Reply<{ name: string; bytes: Uint8Array }>>
}
export interface AgentSessionOptions {
  surface: AgentSurface
  sessionId: string
  fetch?: typeof fetch
  /** A trusted local File registry for this mounted source; disposed with the session. */
  attachments?: AgentAttachmentRegistry
  systemSuffix?(): string
}
interface ActiveRun {
  id: string
  token: number
  generation: number
  begun: boolean
  accepted: boolean
  canceled: boolean
  uncertain: boolean
  attachmentCapture?: AgentAttachmentCapture
  loop?: AgentLoop
  syncMessages?(): void
  done: Promise<AgentSessionRunResult>
  resolve(result: AgentSessionRunResult): void
}
const failure = <T>(code: AgentErrorCode, message: string): Reply<T> => ({
  ok: false,
  code,
  message,
})
const SAFE_ERROR = 'The editor request could not be completed.'
const UNCERTAIN = 'The editor outcome is not yet known. Reconcile before sending another request.'
const clone = <T>(value: T): T => structuredClone(value)
/** Freeze session-owned data in place. A frozen object's children are already frozen. */
const deepFreeze = <T>(value: T): T => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value)) deepFreeze(child)
  }
  return value
}
/** A frozen structural copy that shares strings, so image base64 is never duplicated. */
const frozenCopy = <T>(value: T): T => {
  if (!value || typeof value !== 'object') return value
  if (Array.isArray(value)) return Object.freeze(value.map(frozenCopy)) as T
  const copy: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value)) copy[key] = frozenCopy(child)
  return Object.freeze(copy) as T
}

/** One conversation per mounted editor; does not own the editor or its history. */
export function createAgentSession(options: AgentSessionOptions): AgentSession {
  const attachmentRegistry =
    options.attachments?.sessionId === options.sessionId ? options.attachments : undefined
  const displayLabels = new WeakMap<AgentMessage, string>()
  // The loop owns its messages and may replace their fields (compaction), so each
  // published copy remembers the field values it was made from.
  const messageCopies = new WeakMap<AgentMessage, { fields: unknown[]; copy: AgentMessage }>()
  const displayCopies = new WeakMap<AgentMessage, AgentMessage>()
  const publicMessage = (message: AgentMessage): AgentMessage => {
    const fields = Object.values(message)
    const cached = messageCopies.get(message)
    if (
      cached &&
      cached.fields.length === fields.length &&
      cached.fields.every((field, index) => field === fields[index])
    )
      return cached.copy
    const copy = frozenCopy(message)
    messageCopies.set(message, { fields, copy })
    return copy
  }
  let history: AgentMessage[] = []
  const listeners = new Set<(snapshot: AgentSessionSnapshot) => void>()
  const instanceId = globalThis.crypto.randomUUID()
  let sequence = 0
  const id = () => `${instanceId}:${++sequence}`
  const request = () => ({ requestId: id(), sessionId: options.sessionId })
  let token = 0
  let inspectSequence = 0
  let contextToken = -1
  let contextAccessGeneration = -1
  let disposed = false
  let undoing = false
  let pendingUndo: Promise<void> | null = null
  let reconciliation: Promise<void> | null = null
  let uncertainUndo: UndoRequest | null = null
  let active: ActiveRun | null = null
  let uncertainRunId: string | null = null
  let state: AgentSessionSnapshot = {
    status: 'idle',
    access: getAgentAccess(),
    context: null,
    messages: [],
    displayMessages: [],
    receipts: [],
    current: null,
    runId: null,
    text: '',
    error: null,
    errorKind: null,
    tools: [],
    undoneReceiptIds: [],
    incomplete: false,
  }
  // One read-only snapshot per change, shared by every listener: nothing is
  // deep-copied per streamed token. Data crossing to the editor is cloned there.
  const publish = (): AgentSessionSnapshot =>
    Object.freeze({
      ...state,
      access: deepFreeze(state.access),
      context: deepFreeze(state.context),
      messages: deepFreeze(state.messages),
      ...(state.displayMessages ? { displayMessages: deepFreeze(state.displayMessages) } : {}),
      receipts: deepFreeze(state.receipts),
      current: deepFreeze(state.current),
      tools: deepFreeze(state.tools),
      undoneReceiptIds: deepFreeze(state.undoneReceiptIds),
    })
  const notify = () => {
    const snapshot = publish()
    for (const listener of [...listeners]) {
      try {
        listener(snapshot)
      } catch {
        /* Presentation cannot interrupt editor settlement. */
      }
    }
  }
  const mergeReceipts = (receipts: readonly AgentReceipt[]) => {
    const all = new Map(state.receipts.map((receipt) => [receipt.id, receipt]))
    for (const receipt of receipts) all.set(receipt.id, clone(receipt))
    state.receipts = [...all.values()]
  }
  const adoptRun = (run: RunState, expectedRun: string): boolean => {
    if (
      run.runId !== expectedRun ||
      run.receipts.some((receipt) => receipt.runId !== expectedRun) ||
      (run.current && run.current.sessionId !== options.sessionId)
    )
      return false
    mergeReceipts(run.receipts)
    state.current = clone(run.current)
    return true
  }
  const cancelActive = () => {
    token++
    if (!active) return
    active.canceled = true
    active.attachmentCapture?.dispose()
    state.status = 'stopping'
    active.loop?.cancel()
    notify()
  }
  const accessChanged = (
    access: AgentAccess,
    reason: AgentAccessChangeReason = 'configuration',
  ) => {
    // Initial saved access has no older usable provider run to revoke. It may
    // satisfy a first explicit Send already waiting for the settings read.
    const initialHydration =
      reason === 'hydration' && !state.access.available && active?.generation === -1
    const changed =
      access.generation !== state.access.generation || (state.access.available && !access.available)
    state.access = { ...access }
    if (changed && !initialHydration) cancelActive()
    // Call immediately: the editor gate must close before storage/network waits.
    void options.surface
      .setAccess({ ...access })
      .then((reply) => {
        if (reply.ok) {
          for (const run of reply.value) {
            if (run.runId === state.runId) adoptRun(run, run.runId)
            else mergeReceipts(run.receipts)
          }
          notify()
        }
      })
      .catch(() => {
        /* endRun/queryRun remain the authoritative settlement path. */
      })
    notify()
  }
  const unsubscribe = onAgentAccessChange(accessChanged)
  // Hydrate remembered settings once on open without starting a provider call.
  const ready = getConfiguration()
    .then(() => {
      if (disposed) return
      accessChanged(getAgentAccess())
    })
    .catch(() => {
      if (!disposed) {
        state.error = 'AI settings could not be loaded.'
        state.errorKind = null
        notify()
      }
    })
  const current = (run: ActiveRun) =>
    !disposed &&
    active === run &&
    run.token === token &&
    !run.canceled &&
    getAgentAccess().available &&
    getAgentAccess().generation === run.generation
  const blocked = (message: string): AgentSessionRunResult => ({
    runId: '',
    accepted: false,
    outcome: 'error',
    text: '',
    receipts: [],
    error: message,
  })
  const setContext = (context: AgentContext) => {
    if (
      state.context &&
      (state.context.stamp.sourceGeneration !== context.stamp.sourceGeneration ||
        state.context.stamp.sessionId !== context.stamp.sessionId)
    ) {
      state.messages = []
      state.displayMessages = []
      history = []
    }
    contextToken = token
    contextAccessGeneration = getAgentAccess().generation
    state.context = clone(context)
    state.current = clone(context.stamp)
  }
  const readContext = async (selectionId?: string): Promise<Reply<AgentContext>> => {
    try {
      const reply = await options.surface.inspect({
        ...request(),
        ...(selectionId ? { selectionId } : {}),
      })
      if (!reply.ok) return failure(reply.code, SAFE_ERROR)
      if (
        reply.value.stamp.sessionId !== options.sessionId ||
        (selectionId && reply.value.selection?.id !== selectionId)
      )
        return failure('stale', 'The captured selection is no longer available.')
      return { ok: true, value: clone(reply.value) }
    } catch {
      return failure('indeterminate', SAFE_ERROR)
    }
  }
  const inspect: AgentSession['inspect'] = async (input = {}) => {
    if (disposed) return failure('disposed', 'This editor session is closed.')
    const ownSequence = ++inspectSequence
    const reply = await readContext(input.selectionId)
    if (disposed || ownSequence !== inspectSequence)
      return failure('stale', 'A newer context request replaced this request.')
    if (reply.ok && !active) {
      setContext(reply.value)
      notify()
    }
    return reply
  }
  const finishRun = async (
    run: ActiveRun,
    loopResult: AgentRunResult | null,
    error: string | null,
    errorKind: ProviderErrorKind | null = null,
  ): Promise<AgentSessionRunResult> => {
    run.attachmentCapture?.dispose()
    let ledger: RunState | null = null
    if (run.begun) {
      try {
        const reply = await options.surface.endRun({
          ...request(),
          runId: run.id,
          outcome: run.canceled || !!error || run.uncertain ? 'canceled' : 'finished',
        })
        if (reply.ok && reply.value.status !== 'active' && adoptRun(reply.value, run.id))
          ledger = reply.value
      } catch {
        /* A lost acknowledgement cannot establish that no mutation occurred. */
      }
      if (!ledger) {
        uncertainRunId = run.id
        state.status = 'indeterminate'
        error = UNCERTAIN
        errorKind = null
      }
    }
    if (run.loop) {
      history = [...run.loop.messages]
      run.syncMessages?.()
    }
    if (!uncertainRunId) state.status = disposed ? 'disposed' : 'idle'
    state.error = error
    state.errorKind = errorKind
    state.incomplete =
      !error &&
      !uncertainRunId &&
      !run.canceled &&
      !!loopResult &&
      !loopResult.cancelled &&
      (loopResult.turnLimit || !!loopResult.truncated)
    state.text = loopResult?.text ?? state.text
    const result: AgentSessionRunResult = {
      runId: run.id,
      accepted: run.accepted,
      // A failed run is an error even though its editor ledger records it as canceled.
      outcome: uncertainRunId
        ? 'indeterminate'
        : run.canceled || loopResult?.cancelled
          ? 'canceled'
          : error
            ? 'error'
            : ledger?.status === 'canceled'
              ? 'canceled'
              : 'finished',
      text: loopResult?.text ?? '',
      receipts: clone(ledger?.receipts ?? []),
      error,
      errorKind,
    }
    if (active === run) active = null
    notify()
    run.resolve(result)
    return result
  }
  const send: AgentSession['send'] = (input) => {
    if (disposed) return Promise.resolve(blocked('This editor session is closed.'))
    if (active || undoing || reconciliation || uncertainRunId || uncertainUndo)
      return Promise.resolve(
        blocked(
          uncertainRunId || uncertainUndo
            ? UNCERTAIN
            : 'Wait for the current editor action to finish.',
        ),
      )
    if (!input.text.trim()) return Promise.resolve(blocked('Enter a message before sending.'))
    const frozen = clone(input)
    // Capture trusted stored data before the first await. Public input supplies
    // only an equality token, never document content, tools or a policy manifest.
    const preparedContext = frozen.contextId !== undefined ? state.context : null
    if (
      frozen.contextId !== undefined &&
      (!preparedContext ||
        !frozen.contextId ||
        preparedContext.contextId !== frozen.contextId ||
        preparedContext.selection?.id !== frozen.selectionId ||
        contextToken !== token ||
        contextAccessGeneration !== getAgentAccess().generation)
    )
      return Promise.resolve(blocked('The prepared editor context is no longer available.'))
    const capturedContext = preparedContext ? clone(preparedContext) : null
    const capturedAccessGeneration = contextAccessGeneration
    const attachments = frozen.attachments ?? []
    if (
      attachments.some((attachment) => !attachment.id) ||
      new Set(attachments.map((attachment) => attachment.id)).size !== attachments.length
    )
      return Promise.resolve(blocked('Attachment references must be unique.'))
    let attachmentCapture: AgentAttachmentCapture | undefined
    const textReferences = attachments.filter((attachment) => !attachment.image)
    if (textReferences.length) {
      if (!attachmentRegistry)
        return Promise.resolve(blocked('The local attachments are unavailable for this session.'))
      try {
        // Capture local File authority synchronously, not after settings/context awaits.
        attachmentCapture = attachmentRegistry.capture(
          options.sessionId,
          textReferences.map((attachment) => attachment.id),
        )
        const registered = new Map(attachmentCapture.files.map((file) => [file.id, file]))
        for (const attachment of textReferences)
          attachment.name = registered.get(attachment.id)!.name
      } catch {
        attachmentCapture?.dispose()
        return Promise.resolve(blocked('The local attachments are unavailable for this session.'))
      }
    }
    let resolve!: (result: AgentSessionRunResult) => void
    const done = new Promise<AgentSessionRunResult>((complete) => {
      resolve = complete
    })
    const run: ActiveRun = {
      id: id(),
      token,
      generation: -1,
      begun: false,
      accepted: false,
      canceled: false,
      uncertain: false,
      ...(attachmentCapture ? { attachmentCapture } : {}),
      done,
      resolve,
    }
    active = run
    inspectSequence++
    state = {
      ...state,
      status: 'preparing',
      runId: run.id,
      text: '',
      error: null,
      errorKind: null,
      tools: [],
      incomplete: false,
    }
    notify()
    void (async () => {
      let result: AgentRunResult | null = null
      let error: string | null = null
      let errorKind: ProviderErrorKind | null = null
      try {
        await ready
        state.access = getAgentAccess()
        run.generation = state.access.generation
        if (capturedContext && run.generation !== capturedAccessGeneration)
          error = 'The prepared editor context is no longer available.'
        else if (!state.access.available) error = 'Configure an AI provider before sending.'
        else if (current(run)) {
          const accessReply = await options.surface.setAccess({ ...state.access })
          if (!accessReply.ok) error = SAFE_ERROR
          else if (current(run)) {
            const contextReply: Reply<AgentContext> = capturedContext
              ? { ok: true, value: capturedContext }
              : await readContext(frozen.selectionId)
            if (!contextReply.ok) error = contextReply.message
            else if (current(run)) {
              const context = contextReply.value
              if (
                attachments.length &&
                context.manifest.tools.some(({ tool }) => tool.name === 'read_attachment')
              )
                throw new Error('The editor uses a reserved attachment tool name.')
              setContext(context)
              // Even a lost begin acknowledgement may leave a live editor run.
              run.begun = true
              const begin = await options.surface.beginRun({
                ...request(),
                runId: run.id,
                contextId: context.contextId,
                expected: clone(context.stamp),
                policyRevision: context.manifest.policyRevision,
                accessGeneration: run.generation,
                attachmentIds: attachments.map((attachment) => attachment.id),
              })
              if (!begin.ok) {
                run.begun = begin.code === 'indeterminate'
                error = SAFE_ERROR
              } else {
                run.begun = true
                if (!adoptRun(begin.value, run.id) || begin.value.status !== 'active')
                  error = SAFE_ERROR
                else if (current(run)) {
                  const bridge = createSurfaceAgentSkill({
                    surface: options.surface,
                    context,
                    runId: run.id,
                    attachments: attachments.map(({ id, name }) => ({
                      id,
                      ...(name ? { name } : {}),
                    })),
                    requestId: id,
                    operationId: id,
                    isCurrent: () => current(run),
                    onResult: (_call, value) => {
                      mergeReceipts(value.receipts)
                      notify()
                    },
                    onInvalidated: cancelActive,
                    onIndeterminate: () => {
                      run.uncertain = true
                      cancelActive()
                    },
                  })
                  let resolveLoop!: (value: AgentRunResult | null) => void
                  const loopDone = new Promise<AgentRunResult | null>((complete) => {
                    resolveLoop = complete
                  })
                  let submittedText = ''
                  let labeled = false
                  const syncMessages = () => {
                    const messages = [...loop.messages]
                    if (!labeled && submittedText) {
                      for (let i = messages.length - 1; i >= 0; i--) {
                        const message = messages[i]!
                        if (message.role === 'user' && message.text === submittedText) {
                          displayLabels.set(message, frozen.displayText ?? frozen.text)
                          labeled = true
                          break
                        }
                      }
                    }
                    const copies = messages.map(publicMessage)
                    state.messages = Object.freeze(copies)
                    state.displayMessages = Object.freeze(
                      messages.map((message, index) => {
                        const copy = copies[index]!
                        const label = message.role === 'user' && displayLabels.get(message)
                        if (!label) return copy
                        let display = displayCopies.get(copy)
                        if (!display) {
                          display = Object.freeze({ ...copy, text: label })
                          displayCopies.set(copy, display)
                        }
                        return display
                      }),
                    )
                  }
                  const loop = new AgentLoop({
                    transport: createAgentTransport({
                      accessGeneration: run.generation,
                      ...(options.fetch ? { fetch: options.fetch } : {}),
                    }),
                    skill: attachments.length
                      ? composeSkills(context.manifest.domain, '', [
                          bridge.skill,
                          createAttachmentSkill(attachments, attachmentCapture, () => current(run)),
                        ])
                      : bridge.skill,
                    formatUserMessage: (instruction, context) => {
                      const text = context ? `${instruction}\n\n${context}` : instruction
                      submittedText = sanitizeAgentPayload(text)
                      return text
                    },
                    ...(options.systemSuffix ? { systemSuffix: options.systemSuffix } : {}),
                    events: {
                      onText: (text) => {
                        state.text = text
                        syncMessages()
                        notify()
                      },
                      onToolStart: (call) => {
                        syncMessages()
                        state.tools = [...state.tools, { call: clone(call) }]
                        notify()
                      },
                      onToolExecuted: ({ call, execution }) => {
                        const rows = [...state.tools]
                        const index = rows.findIndex(
                          (row) => row.call.id === call.id && !row.execution,
                        )
                        if (index >= 0)
                          rows[index] = { call: clone(call), execution: clone(execution) }
                        state.tools = rows
                        notify()
                      },
                      onTurnEnd: () => {
                        state.text = ''
                        syncMessages()
                        notify()
                      },
                      onDone: (value) => resolveLoop(value),
                      onError: (message) => {
                        // Only the transport's fixed provider messages are shown as such.
                        errorKind = providerFailureKind(message)
                        error = errorKind
                          ? message
                          : 'The AI run failed. Its editor effects are being checked.'
                        resolveLoop(null)
                      },
                    },
                  })
                  loop.restore(history)
                  run.loop = loop
                  run.syncMessages = syncMessages
                  run.accepted = true
                  state.status = 'running'
                  notify()
                  // A synchronous subscriber can click Stop while processing
                  // the acceptance notification, before loop.run has begun.
                  if (current(run)) {
                    loop.run(
                      frozen.text,
                      // Already a private copy: `frozen` cloned the input at Send.
                      attachments.flatMap((attachment) =>
                        attachment.image ? [attachment.image] : [],
                      ),
                    )
                    result = await loopDone
                  }
                }
              }
            }
          }
        }
      } catch {
        error = SAFE_ERROR
        errorKind = null
      }
      if (!current(run) && !error) run.canceled = true
      await finishRun(run, result, error, errorKind)
    })()
    return done
  }
  const stop = async () => {
    const run = active
    const undo = pendingUndo
    const recovery = reconciliation
    cancelActive()
    if (run) await run.done
    if (undo) await undo
    if (recovery) await recovery
  }
  const adoptUndo = (value: UndoResult) => {
    state.current = clone(value.current)
    state.undoneReceiptIds = [...new Set([...state.undoneReceiptIds, ...value.undoneReceiptIds])]
  }
  const reconcileNow = async () => {
    if (active || undoing) return
    if (uncertainUndo) {
      // The RPC endpoint deduplicates this exact request, including a pending
      // operation. An ordinary run ledger does not establish undo completion.
      try {
        const reply = await options.surface.undo(clone(uncertainUndo))
        if (reply.ok && reply.value.status !== 'indeterminate') {
          adoptUndo(reply.value)
          uncertainUndo = null
          state.status = disposed ? 'disposed' : 'idle'
          state.error = null
          state.errorKind = null
          notify()
        }
      } catch {
        /* Preserve the exact replay identity and indeterminate state. */
      }
      return
    }
    if (!uncertainRunId) return
    const runId = uncertainRunId
    try {
      let reply = await options.surface.queryRun({ ...request(), runId })
      if (reply.ok && reply.value.status === 'active')
        reply = await options.surface.endRun({ ...request(), runId, outcome: 'canceled' })
      if (reply.ok && reply.value.status !== 'active' && adoptRun(reply.value, runId)) {
        uncertainRunId = null
        state.status = disposed ? 'disposed' : 'idle'
        state.error = null
        state.errorKind = null
        notify()
      }
    } catch {
      /* Keep the visible indeterminate state until a real acknowledgement. */
    }
  }
  const reconcile = (): Promise<void> => {
    if (reconciliation) return reconciliation
    reconciliation = reconcileNow().finally(() => {
      reconciliation = null
    })
    return reconciliation
  }
  const undo: AgentSession['undo'] = async (target) => {
    if (disposed) return failure('disposed', 'This editor session is closed.')
    if (active || undoing || reconciliation || uncertainRunId || uncertainUndo)
      return failure('conflict', 'Wait for the current editor action to settle.')
    undoing = true
    let settle!: () => void
    pendingUndo = new Promise<void>((resolve) => {
      settle = resolve
    })
    state.status = 'preparing'
    state.error = null
    state.errorKind = null
    notify()
    let undoRequest: UndoRequest | null = null
    const markUncertain = () => {
      if (!undoRequest) return
      uncertainUndo = clone(undoRequest)
      state.status = 'indeterminate'
      state.error = UNCERTAIN
      state.errorKind = null
    }
    try {
      const context = await readContext()
      if (!context.ok) return context
      if (disposed) return failure('disposed', 'This editor session is closed.')
      undoRequest = { ...request(), target: clone(target), expected: context.value.stamp }
      const reply = await options.surface.undo(clone(undoRequest))
      if (!reply.ok) {
        if (reply.code === 'indeterminate') markUncertain()
        return failure(reply.code, SAFE_ERROR)
      }
      adoptUndo(reply.value)
      if (reply.value.status === 'indeterminate') markUncertain()
      return { ok: true, value: clone(reply.value) }
    } catch {
      markUncertain()
      return failure('indeterminate', SAFE_ERROR)
    } finally {
      undoing = false
      pendingUndo = null
      if (!uncertainUndo) state.status = disposed ? 'disposed' : 'idle'
      settle()
      notify()
    }
  }
  return {
    get snapshot() {
      return publish()
    },
    subscribe(listener) {
      listeners.add(listener)
      try {
        listener(publish())
      } catch {
        /* Isolate UI errors. */
      }
      return () => listeners.delete(listener)
    },
    inspect,
    send,
    stop,
    deactivate: stop,
    reconcile,
    undo,
    async readAttachmentFile(runId, attachmentId, accept) {
      const run = active
      if (disposed || !run || run.id !== runId || !current(run) || !run.attachmentCapture)
        return failure('stale', 'The attachment is not part of an active run.')
      const result = await run.attachmentCapture.file(attachmentId, accept)
      if (!result.ok) return failure(result.code, result.error)
      if (active !== run || !current(run))
        return failure('stale', 'The attachment is not part of an active run.')
      return { ok: true, value: { name: result.name, bytes: result.bytes } }
    },
    async clear() {
      if (disposed || active || undoing || reconciliation || uncertainRunId || uncertainUndo)
        return false
      // Invalidate in-flight inspections and any prepared context of the old chat.
      token++
      inspectSequence++
      contextToken = -1
      history = []
      state = {
        ...state,
        status: 'idle',
        context: null,
        messages: [],
        displayMessages: [],
        runId: null,
        text: '',
        error: null,
        errorKind: null,
        tools: [],
        incomplete: false,
      }
      notify()
      return true
    },
    async dispose() {
      if (disposed) return
      disposed = true
      attachmentRegistry?.dispose()
      inspectSequence++
      unsubscribe()
      await stop()
      if (!uncertainRunId && !uncertainUndo) state.status = 'disposed'
      notify()
      listeners.clear()
    },
  }
}
