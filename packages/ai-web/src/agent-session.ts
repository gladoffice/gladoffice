// SPDX-License-Identifier: Apache-2.0
import { replyLanguageLine } from './reply-language'
import {
  AgentLoop,
  composeSkills,
  isCompactionSummary,
  type AgentSkill,
  type AgentImage,
  type AgentMessage,
  type AgentRunResult,
  type AgentToolCall,
  type ToolExecution,
} from '@gladoffice/agent-core'
import type {
  AgentContext,
  AgentErrorCode,
  AgentProgress,
  AgentSurface,
  DestructiveNotice,
  Reply,
  UndoStatus,
} from '@gladoffice/platform'
import { createSurfaceAgentSkill } from './agent-skill'
import {
  createAttachmentSkill,
  type AgentAttachmentCapture,
  type AgentAttachmentRegistry,
} from './agent-attachments'
import {
  createAgentTransport,
  providerFailureKind,
  providerFailureProblem,
} from './agent-transport'
import type { ProviderProblem } from './provider-problems'
import { complete, type ProviderErrorKind } from './client'
import { agentStyleLine, createDocumentReview, type AgentStyleChoice } from './agent-review'
import { withRunBudget } from './run-budget'
import {
  getAgentAccess,
  getConfiguration,
  modelReadsPictures,
  onAgentAccessChange,
  visionSibling,
  type AgentAccess,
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
  attachments?: AgentSessionAttachment[]
  /**
   * The user's Continue of the incomplete run before it: its changes join that run's
   * record, so Undo run takes both back (docs/spec/ai.md, Edits).
   */
  continues?: boolean
  /** Retry of the failed run before it: its words and failure note leave the transcript. */
  retries?: boolean
  /**
   * The style chosen in a visual editor's dock: the model-facing text names it
   * (docs/spec/ai.md, Style and self-review in the dock).
   */
  style?: AgentStyleChoice
  /** Review before finishing, where the editor has `design_check` and `render`. */
  review?: boolean
}
/** One run that changed the document: its change summaries, undone as one group. */
export interface AgentRunRecord {
  runId: string
  /** Later runs that continued this one (Continue), oldest first; undone with it. */
  parts?: readonly string[]
  changes: readonly string[]
  undone: boolean
  /** Undo run took back only the later parts: the rest needs the editor's Undo. */
  partial?: boolean
}
/**
 * What the dock shows, kept apart from the model's history (compaction, markers and
 * repeated instructions never reach it): the user's words, the assistant's text and
 * notes for a stopped or failed run, a run without a text answer and a summarized
 * stretch of conversation.
 */
export type AgentDisplayEntry =
  | {
      role: 'user' | 'assistant'
      text: string
      runId: string
      images?: readonly AgentImage[]
    }
  | {
      role: 'note'
      note: 'stopped' | 'failed' | 'final' | 'summarized'
      text: ''
      runId: string
      /** `failed`: the provider failure, when it was one. */
      errorKind?: ProviderErrorKind | null
      /** `failed`: what exactly went wrong with the provider request, when known. */
      problem?: ProviderProblem | null
      /** `final`: the summaries of what the run changed. */
      changes?: readonly string[]
    }
/** Model-facing directive at the end of each editor's prompt (docs/spec/ai.md, Prompt caching). */
export const REPLY_LANGUAGE_DIRECTIVE =
  "\n\nReply in the language of the user's latest message, whatever the language of the document, the tools or earlier messages. Never think aloud in visible text: before or between tool calls write at most one short sentence, and keep tool names, ids and deliberation out of every reply."
export interface AgentSessionRunResult {
  runId: string
  accepted: boolean
  outcome: 'finished' | 'canceled' | 'error'
  text: string
  /** Summaries of the tool calls that changed the document. */
  changes: readonly string[]
  error: string | null
  /** Set when the provider request failed; the panel shows a localized message per kind. */
  errorKind?: ProviderErrorKind | null
}
export interface AgentSessionSnapshot {
  status: 'idle' | 'preparing' | 'running' | 'stopping' | 'disposed'
  access: AgentAccess
  context: AgentContext | null
  messages: readonly AgentMessage[]
  /** The dock's transcript; never restored into model history. */
  displayMessages?: readonly AgentDisplayEntry[]
  /** Runs that changed the document, oldest first; kept by New chat. */
  runs: readonly AgentRunRecord[]
  runId: string | null
  /** Current turn text; history receives the assistant only when that turn finishes. */
  text: string
  error: string | null
  /** Set when the provider request failed; null for every other error. */
  errorKind?: ProviderErrorKind | null
  /** `progress` is the latest report of a tool that is still running. */
  tools: readonly { call: AgentToolCall; execution?: ToolExecution; progress?: AgentProgress }[]
  /** The last run ended at its turn limit or the provider's output limit; Continue may finish it. */
  incomplete?: boolean
  /** The incomplete run's answer was cut off by the provider's output limit. */
  outputLimit?: boolean
  /** The last run was stopped by the user (Stop, Esc, a tab switch). */
  stopped?: boolean
  /** The provider problem of the last run's error, when it was one. */
  problem?: ProviderProblem | null
  /** What the model is doing before its text shows: thinking or writing a step. */
  phase?: 'thinking' | 'tool-input' | null
  /**
   * A destructive call waits for the user's Allow once or Deny (docs/spec/ai.md,
   * Confirming destructive actions); answered with `confirm(id, allow)`.
   */
  confirm?: AgentConfirmRequest | null
}
export interface AgentConfirmRequest {
  id: string
  /** The tool's name, as on its activity row. */
  tool: string
  /** What the call would do; null when the editor could not check it (fail closed). */
  notice: DestructiveNotice | null
}
export interface AgentSession {
  readonly snapshot: AgentSessionSnapshot
  subscribe(listener: (snapshot: AgentSessionSnapshot) => void): () => void
  inspect(options?: { selectionId?: string }): Promise<Reply<AgentContext>>
  send(input: AgentSessionSendInput): Promise<AgentSessionRunResult>
  stop(): Promise<void>
  deactivate(): Promise<void>
  dispose(): Promise<void>
  /**
   * Undo a run as one group while it is the latest change in the editor; `partial` when
   * only its later Continue parts could be taken back.
   */
  undo(runId: string): Promise<Reply<UndoStatus | 'partial'>>
  /** Answer the pending confirm: run the call once, or deny it. Unknown ids are ignored. */
  confirm(id: string, allow: boolean): void
  /** New chat: drop the conversation and the stored context; runs stay undoable. */
  clear(): Promise<boolean>
  /**
   * The bytes of a file the user attached to the active run, for an editor tool
   * (docs/spec/workspace-agent-host.md, Run attachments).
   */
  readAttachmentFile(
    runId: string,
    attachmentId: string,
    accept: readonly string[],
  ): Promise<Reply<{ name: string; bytes: Uint8Array }>>
}
/**
 * Workspace tools offered beside the editor's own (docs/spec/agent-rpc.md, Workspace
 * control › The dock): tabs, files, saving, history and other tabs' surfaces.
 */
export interface AgentSessionWorkspace {
  /**
   * The tools for one run; `reserved` names the editor's tools, which win. `confirm`
   * asks the user before a destructive call, as for the editor's own tools.
   */
  skill(
    isCurrent: () => boolean,
    reserved: readonly string[],
    onProgress?: (call: AgentToolCall, progress: AgentProgress) => void,
    confirm?: (call: AgentToolCall, notice: DestructiveNotice | null) => Promise<boolean>,
  ): AgentSkill
  /** The run ended: end the editor runs its tools began in other tabs. */
  endRun(): Promise<void>
}
export interface AgentSessionOptions {
  surface: AgentSurface
  /** Loads the workspace tools at a Send; without them the dock works in its own tab. */
  workspace?(): Promise<AgentSessionWorkspace | undefined>
  sessionId: string
  fetch?: typeof fetch
  /** A trusted local File registry for this mounted source; disposed with the session. */
  attachments?: AgentAttachmentRegistry
  systemSuffix?(): string
  /**
   * The user's standing instructions for this editor as a system prompt section
   * (`instructionsPrompt`), read at each Send; '' without any.
   */
  instructions?(): Promise<string>
}
interface ActiveRun {
  id: string
  token: number
  generation: number
  begun: boolean
  accepted: boolean
  canceled: boolean
  continues: boolean
  changes: string[]
  attachmentCapture?: AgentAttachmentCapture
  workspace?: AgentSessionWorkspace
  loop?: AgentLoop
  syncMessages?(): void
  /** The text of the turn that failed, kept in the transcript after an error. */
  partial?(): string
  done: Promise<AgentSessionRunResult>
  resolve(result: AgentSessionRunResult): void
}
const failure = <T>(code: AgentErrorCode, message: string): Reply<T> => ({
  ok: false,
  code,
  message,
})
const SAFE_ERROR = 'The editor request could not be completed.'
/**
 * A conversation this long folds its older half into a summary the model writes at the
 * next Send (docs/spec/ai.md, Long conversations); MAX_HISTORY_MESSAGES only bounds it
 * when the summary fails.
 */
const COMPACT_MESSAGES = 40
const MAX_HISTORY_MESSAGES = 80
const EDITOR_LOST = 'The editor did not respond.'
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
  let transcript: AgentDisplayEntry[] = []
  /** The compaction summary already noted in the transcript. */
  let summarized: string | null = null
  const show = (entry: AgentDisplayEntry) => {
    transcript = [...transcript, Object.freeze(entry)]
    state.displayMessages = Object.freeze(transcript)
  }
  // The loop owns its messages and may replace their fields (compaction), so each
  // published copy remembers the field values it was made from.
  const messageCopies = new WeakMap<AgentMessage, { fields: unknown[]; copy: AgentMessage }>()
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
  let token = 0
  let inspectSequence = 0
  let disposed = false
  let pendingUndo: Promise<unknown> | null = null
  let active: ActiveRun | null = null
  /** The record of the latest run, which a Continue joins. */
  let continuable: string | null = null
  /** The confirm waiting for the user; a run asks one at a time (calls are serialized). */
  let asking: { id: string; run: ActiveRun; resolve(allow: boolean): void } | null = null
  let confirmSequence = 0
  /** Settle the waiting confirm (a deny unless the user allowed it) and hide it. */
  const settleConfirm = (allow = false) => {
    const pending = asking
    if (!pending) return
    asking = null
    state.confirm = null
    pending.resolve(allow)
  }
  let state: AgentSessionSnapshot = {
    status: 'idle',
    access: getAgentAccess(),
    context: null,
    messages: [],
    displayMessages: [],
    runs: [],
    runId: null,
    text: '',
    error: null,
    errorKind: null,
    tools: [],
    incomplete: false,
    outputLimit: false,
    stopped: false,
    phase: null,
    problem: null,
    confirm: null,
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
      runs: deepFreeze(state.runs),
      tools: deepFreeze(state.tools),
      confirm: deepFreeze(state.confirm ?? null),
    })
  const notify = () => {
    const snapshot = publish()
    for (const listener of [...listeners]) {
      try {
        listener(snapshot)
      } catch {
        /* Presentation cannot interrupt the run. */
      }
    }
  }
  const cancelActive = () => {
    token++
    if (!active) return
    active.canceled = true
    settleConfirm()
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
    changes: [],
    error: message,
  })
  const readContext = async (selectionId?: string): Promise<Reply<AgentContext>> => {
    const reply = await options.surface.inspect(selectionId ? { selectionId } : {})
    if (!reply.ok)
      return failure(
        reply.code,
        reply.code === 'timeout' || reply.code === 'disposed' ? EDITOR_LOST : reply.message,
      )
    if (selectionId && reply.value.selection?.id !== selectionId)
      return failure('stale', 'The captured selection is no longer available.')
    return { ok: true, value: clone(reply.value) }
  }
  const inspect: AgentSession['inspect'] = async (input = {}) => {
    if (disposed) return failure('disposed', 'This editor session is closed.')
    const ownSequence = ++inspectSequence
    const reply = await readContext(input.selectionId)
    if (disposed || ownSequence !== inspectSequence)
      return failure('stale', 'A newer context request replaced this request.')
    if (reply.ok && !active) {
      state.context = reply.value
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
    if (asking?.run === run) settleConfirm()
    run.attachmentCapture?.dispose()
    if (run.begun)
      await options.surface.endRun({ runId: run.id }).catch(() => {
        /* The editor ends its run on disposal too. */
      })
    if (run.accepted)
      await run.workspace?.endRun().catch(() => {
        /* Each editor ends its run on disposal too. */
      })
    if (run.changes.length) {
      // a Continue joins the run it continues while that is still the latest record
      const last = state.runs.at(-1)
      state.runs =
        run.continues && last && !last.undone && last.runId === continuable
          ? [
              ...state.runs.slice(0, -1),
              {
                ...last,
                parts: [...(last.parts ?? []), run.id],
                changes: [...last.changes, ...run.changes],
              },
            ]
          : [...state.runs, { runId: run.id, changes: [...run.changes], undone: false }]
    }
    if (run.loop) {
      history = [...run.loop.messages]
      run.syncMessages?.()
      // a folded conversation is noted once, before the run that folded it
      const summary = history[0]
      if (summary && isCompactionSummary(summary) && summary.role === 'user') {
        if (summary.text !== summarized) {
          summarized = summary.text
          const at = transcript.findIndex((entry) => entry.runId === run.id)
          if (at >= 0) {
            const note: AgentDisplayEntry = Object.freeze({
              role: 'note',
              note: 'summarized',
              text: '',
              runId: run.id,
            })
            transcript = [...transcript.slice(0, at), note, ...transcript.slice(at)]
            state.displayMessages = Object.freeze(transcript)
          }
        }
      }
    }
    const canceled = !error && (run.canceled || !!loopResult?.cancelled)
    // the transcript keeps what the run said, then why it ended without an answer
    const said = loopResult?.text || (error ? (run.partial?.() ?? '') : '')
    if (said) show({ role: 'assistant', text: said, runId: run.id })
    state.phase = null
    state.problem = error && errorKind ? providerFailureProblem(error) : null
    if (error)
      show({
        role: 'note',
        note: 'failed',
        text: '',
        runId: run.id,
        errorKind,
        problem: state.problem,
      })
    else if (canceled) show({ role: 'note', note: 'stopped', text: '', runId: run.id })
    else if (!said)
      show({ role: 'note', note: 'final', text: '', runId: run.id, changes: [...run.changes] })
    // the record a later Continue may join: the one this run made or joined
    const record = state.runs.at(-1)
    if (record && (record.runId === run.id || record.parts?.includes(run.id)))
      continuable = record.runId
    else if (!run.continues) continuable = null
    state.stopped = canceled
    state.status = disposed ? 'disposed' : 'idle'
    state.error = error
    state.errorKind = errorKind
    state.incomplete =
      !error &&
      !run.canceled &&
      !!loopResult &&
      !loopResult.cancelled &&
      (loopResult.turnLimit || !!loopResult.truncated)
    state.outputLimit = state.incomplete && !loopResult?.turnLimit
    state.text = loopResult?.text ?? state.text
    const result: AgentSessionRunResult = {
      runId: run.id,
      accepted: run.accepted,
      outcome: error ? 'error' : run.canceled || loopResult?.cancelled ? 'canceled' : 'finished',
      text: loopResult?.text ?? '',
      changes: [...run.changes],
      error,
      errorKind,
    }
    if (active === run) active = null
    notify()
    run.resolve(result)
    return result
  }
  /** names the language of the user's latest message for the reply (reply-language.ts) */
  let replyLine = ''
  const send: AgentSession['send'] = (input) => {
    if (disposed) return Promise.resolve(blocked('This editor session is closed.'))
    if (active || pendingUndo)
      return Promise.resolve(blocked('Wait for the current editor action to finish.'))
    if (!input.text.trim()) return Promise.resolve(blocked('Enter a message before sending.'))
    const frozen = clone(input)
    // the language the reply takes: the user's own words (a Continue says nothing new)
    if (!frozen.continues) replyLine = replyLanguageLine(frozen.displayText ?? frozen.text)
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
      id: `${instanceId}:${++sequence}`,
      token,
      generation: -1,
      begun: false,
      accepted: false,
      canceled: false,
      continues: frozen.continues === true,
      changes: [],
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
      outputLimit: false,
      stopped: false,
      phase: null,
      problem: null,
      confirm: null,
    }
    // a Retry replaces the failed request in the transcript instead of repeating it
    const last = transcript.at(-1)
    if (frozen.retries && last?.role === 'note' && last.note === 'failed') {
      transcript = transcript.filter((entry) => entry.runId !== last.runId)
      state.displayMessages = Object.freeze(transcript)
    }
    // the user's words show at once, and stay whatever happens to the run
    const images = attachments.flatMap((attachment) => (attachment.image ? [attachment.image] : []))
    show({
      role: 'user',
      text: frozen.displayText ?? frozen.text,
      runId: run.id,
      ...(images.length ? { images } : {}),
    })
    notify()
    void (async () => {
      let result: AgentRunResult | null = null
      let error: string | null = null
      let errorKind: ProviderErrorKind | null = null
      try {
        await ready
        state.access = getAgentAccess()
        run.generation = state.access.generation
        if (!state.access.available) error = 'Configure an AI provider before sending.'
        else if (current(run)) {
          const contextReply = await readContext(frozen.selectionId)
          if (!contextReply.ok) error = contextReply.message
          else if (current(run)) {
            const context = contextReply.value
            if (
              attachments.length &&
              context.manifest.tools.some((tool) => tool.name === 'read_attachment')
            )
              throw new Error('The editor uses a reserved attachment tool name.')
            state.context = context
            const workspace = await options.workspace?.().catch(() => undefined)
            if (workspace) run.workspace = workspace
            const standing = options.instructions
              ? await options.instructions().catch(() => '')
              : ''
            const begin = await options.surface.beginRun({
              runId: run.id,
              ...(context.selection ? { selectionId: context.selection.id } : {}),
              attachmentIds: attachments.map((attachment) => attachment.id),
            })
            if (!begin.ok)
              error =
                begin.code === 'timeout' || begin.code === 'disposed' ? EDITOR_LOST : begin.message
            else {
              run.begun = true
              if (current(run)) {
                // a destructive call waits for Allow once or Deny; Stop denies it
                const confirm = (call: AgentToolCall, notice: DestructiveNotice | null) =>
                  new Promise<boolean>((resolve) => {
                    if (!current(run)) return resolve(false)
                    settleConfirm()
                    const id = `${run.id}:confirm:${++confirmSequence}`
                    asking = { id, run, resolve }
                    state.confirm = {
                      id,
                      tool: call.name,
                      notice: notice ? clone(notice) : null,
                    }
                    notify()
                  })
                // a running tool's latest report, shown on its row until it finishes
                const progressed = (call: AgentToolCall, progress: AgentProgress) => {
                  if (!current(run)) return
                  const index = state.tools.findIndex(
                    (row) => row.call.id === call.id && !row.execution,
                  )
                  if (index < 0) return
                  const rows = [...state.tools]
                  rows[index] = { call: rows[index]!.call, progress: { ...progress } }
                  state.tools = rows
                  notify()
                }
                const skill = createSurfaceAgentSkill({
                  surface: options.surface,
                  context,
                  runId: run.id,
                  attachments: attachments.map(({ id, name }) => ({
                    id,
                    ...(name ? { name } : {}),
                  })),
                  isCurrent: () => current(run),
                  onExecuted: (_call, execution) => {
                    if (execution.mutated) run.changes.push(execution.summary)
                  },
                  onEditorLost: () => {
                    error = EDITOR_LOST
                    cancelActive()
                  },
                  onProgress: progressed,
                  confirm,
                })
                let resolveLoop!: (value: AgentRunResult | null) => void
                const loopDone = new Promise<AgentRunResult | null>((complete) => {
                  resolveLoop = complete
                })
                const syncMessages = () => {
                  state.messages = Object.freeze([...loop.messages].map(publicMessage))
                }
                const runSkill = (() => {
                  const editorTools = context.manifest.tools.map((tool) => tool.name)
                  const skills: AgentSkill[] = [
                    skill,
                    ...(run.workspace
                      ? [
                          run.workspace.skill(
                            () => current(run),
                            [...editorTools, 'read_attachment'],
                            progressed,
                            confirm,
                          ),
                        ]
                      : []),
                    ...(attachments.length
                      ? [createAttachmentSkill(attachments, attachmentCapture, () => current(run))]
                      : []),
                  ]
                  return skills.length > 1
                    ? composeSkills(context.manifest.domain, '', skills)
                    : skill
                })()
                // Review before finishing: only where the editor can check and draw its result
                const ownTools = new Set(context.manifest.tools.map((tool) => tool.name))
                const reviews =
                  frozen.review && ownTools.has('design_check') && ownTools.has('render')
                const configuration = reviews ? await getConfiguration().catch(() => null) : null
                const pictures = !configuration || modelReadsPictures(configuration) !== false
                // the model that looks for the review: the configured one, or its vision sibling
                const eyes =
                  configuration && (pictures ? configuration : visionSibling(configuration))
                const review = reviews
                  ? createDocumentReview({
                      execute: (call, signal) => runSkill.executeTool(call, signal),
                      pictures,
                      // the user's words in this conversation (docs/spec/ai.md, Design review)
                      brief: () =>
                        transcript
                          .filter((entry) => entry.role === 'user')
                          .map((entry) => entry.text)
                          .join('\n'),
                      ...(eyes
                        ? {
                            look: (text: string, images: AgentImage[], signal?: AbortSignal) =>
                              complete(
                                eyes,
                                {
                                  system: runSkill.systemPrompt,
                                  messages: [{ role: 'user', text, images }],
                                  maxTokens: 4096,
                                  thinking: false,
                                },
                                {
                                  ...(options.fetch ? { fetch: options.fetch } : {}),
                                  ...(signal ? { signal } : {}),
                                },
                              ).then((completion) => completion.text),
                          }
                        : {}),
                      overBudget: (): boolean => {
                        const messages: AgentMessage[] = [...loop.messages]
                        return withRunBudget(messages) !== messages
                      },
                      onStep: (call, execution) => {
                        if (!current(run)) return
                        state.tools = execution
                          ? state.tools.map((row) =>
                              row.call.id === call.id
                                ? { call: clone(call), execution: clone(execution) }
                                : row,
                            )
                          : [...state.tools, { call: clone(call) }]
                        notify()
                      },
                    })
                  : undefined
                const loop: AgentLoop = new AgentLoop({
                  compaction: { maxMessages: COMPACT_MESSAGES },
                  maxHistory: MAX_HISTORY_MESSAGES,
                  transport: createAgentTransport({
                    accessGeneration: run.generation,
                    domain: context.manifest.domain,
                    ...(options.fetch ? { fetch: options.fetch } : {}),
                  }),
                  skill: runSkill,
                  ...(review ? { review } : {}),
                  // the reply follows the user's latest message, then their standing instructions
                  systemSuffix: () =>
                    REPLY_LANGUAGE_DIRECTIVE +
                    replyLine +
                    (options.systemSuffix?.() ?? '') +
                    standing,
                  events: {
                    onPhase: (phase) => {
                      const next =
                        phase.kind === 'thinking' || phase.kind === 'tool-input' ? phase.kind : null
                      if (next === state.phase) return
                      state.phase = next
                      notify()
                    },
                    onText: (text) => {
                      state.phase = null
                      state.text = text
                      syncMessages()
                      notify()
                    },
                    onToolStart: (call) => {
                      state.phase = null
                      syncMessages()
                      state.tools = [...state.tools, { call: clone(call) }]
                      notify()
                    },
                    onToolExecuted: ({ call, execution }) => {
                      const rows = [...state.tools]
                      const index = rows.findIndex(
                        (row) => row.call.id === call.id && !row.execution,
                      )
                      // the activity row shows text; pictures stay in model history only
                      const { images: _images, ...shown } = execution
                      if (index >= 0) rows[index] = { call: clone(call), execution: clone(shown) }
                      state.tools = rows
                      notify()
                    },
                    onTurnEnd: () => {
                      // what the model said before its tool calls stays in the transcript
                      if (state.text) show({ role: 'assistant', text: state.text, runId: run.id })
                      state.text = ''
                      syncMessages()
                      notify()
                    },
                    onDone: (value) => resolveLoop(value),
                    onError: (message) => {
                      // Only the transport's fixed provider messages are shown as such.
                      errorKind = providerFailureKind(message)
                      error = errorKind ? message : 'The AI run failed.'
                      resolveLoop(null)
                    },
                  },
                })
                // the run's start folds a long conversation into the model's summary
                loop.restore(history, { deferCompaction: true })
                run.loop = loop
                run.syncMessages = syncMessages
                run.partial = () => state.text
                run.accepted = true
                state.status = 'running'
                notify()
                // A synchronous subscriber can click Stop while processing
                // the acceptance notification, before loop.run has begun.
                if (current(run)) {
                  loop.run(
                    frozen.style
                      ? `${frozen.text}\n\n${agentStyleLine(frozen.style)}`
                      : frozen.text,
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
    cancelActive()
    if (run) await run.done
    if (undo) await undo
  }
  const undo: AgentSession['undo'] = async (runId) => {
    if (disposed) return failure('disposed', 'This editor session is closed.')
    if (active || pendingUndo) return failure('busy', 'Wait for the current editor action.')
    const record = state.runs.find((entry) => entry.runId === runId)
    if (!record || record.undone) return { ok: true, value: 'gone' }
    state.status = 'preparing'
    state.error = null
    state.errorKind = null
    notify()
    // a run and its Continue parts, newest first: each is its own group in the editor
    const parts = [record.runId, ...(record.parts ?? [])].reverse()
    const pending = (async (): Promise<Reply<UndoStatus | 'partial'>> => {
      let taken = 0
      for (const part of parts) {
        const reply = await options.surface.undoRun({ runId: part })
        if (!reply.ok || reply.value === 'not-latest')
          return taken ? { ok: true, value: 'partial' } : reply
        if (reply.value === 'undone') taken++
      }
      return { ok: true, value: taken ? 'undone' : 'gone' }
    })()
    pendingUndo = pending
    try {
      const reply = await pending
      if (reply.ok && reply.value !== 'not-latest')
        state.runs = state.runs.map((entry) =>
          entry.runId === runId
            ? { ...entry, undone: true, ...(reply.value === 'partial' ? { partial: true } : {}) }
            : entry,
        )
      if (state.runs.at(-1)?.undone) continuable = null
      return reply.ok
        ? reply
        : failure(
            reply.code,
            reply.code === 'timeout' || reply.code === 'disposed' ? EDITOR_LOST : reply.message,
          )
    } finally {
      pendingUndo = null
      state.status = disposed ? 'disposed' : 'idle'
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
    confirm(id, allow) {
      if (disposed || asking?.id !== id) return
      settleConfirm(allow === true)
      notify()
    },
    stop,
    deactivate: stop,
    undo,
    async readAttachmentFile(runId, attachmentId, accept) {
      const run = active
      if (disposed || !run || run.id !== runId || !current(run) || !run.attachmentCapture)
        return failure('stale', 'The attachment is not part of an active run.')
      const result = await run.attachmentCapture.file(attachmentId, accept)
      if (!result.ok)
        return failure(result.code === 'unsupported' ? 'unsupported' : 'stale', result.error)
      if (active !== run || !current(run))
        return failure('stale', 'The attachment is not part of an active run.')
      return { ok: true, value: { name: result.name, bytes: result.bytes } }
    },
    async clear() {
      if (disposed || active || pendingUndo) return false
      // Invalidate in-flight inspections of the old chat.
      token++
      inspectSequence++
      history = []
      transcript = []
      summarized = null
      continuable = null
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
        outputLimit: false,
        stopped: false,
        phase: null,
        problem: null,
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
      state.status = 'disposed'
      notify()
      listeners.clear()
    },
  }
}
