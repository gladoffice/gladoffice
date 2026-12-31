// SPDX-License-Identifier: Apache-2.0
import type {
  AgentSkill,
  AgentImage,
  AgentMessage,
  AgentToolCall,
  ToolExecution,
} from '@gladoffice/agent-core'
import type {
  AgentContext,
  AgentProgress,
  AgentSurface,
  DestructiveNotice,
  Reply,
  UndoStatus,
} from '@gladoffice/platform'
import type { AgentAttachmentRegistry } from './agent-attachments'
import type { AcpProblem, ProviderProblem } from './provider-problems'
export type { AcpProblem } from './provider-problems'
import type { ProviderErrorKind } from './client'
import type { AgentStyleChoice } from './agent-review'
import type { AgentAccess } from './settings'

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
      /** `failed`: the seconds a rate limit asks to wait, when the provider says. */
      wait?: number | undefined
      /** `final`: the summaries of what the run changed. */
      changes?: readonly string[]
      /** `failed`: the local agent's problem, when it was one (docs/spec/ai-acp.md). */
      acp?: AcpProblemNote | null
    }
/** Why a run failed, as a note and the session's last error both hold it. */
export interface AgentFailure {
  errorKind?: ProviderErrorKind | null
  problem?: ProviderProblem | null
  wait?: number | undefined
  acp?: AcpProblemNote | null
}
export interface AcpProblemNote {
  problem: AcpProblem
  /** `login`: the agent's login steps from the agent list, shown apart from the text. */
  command?: string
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
  /** The local agent's problem of the last run's error, when it was one. */
  acp?: AcpProblemNote | null
  /** What the model is doing before its text shows: thinking or writing a step. */
  phase?: 'thinking' | 'tool-input' | 'waiting' | null
  /** The seconds a rate limit asks to wait: during phase `waiting`, or the last run's error. */
  wait?: number | undefined
  /**
   * A destructive call waits for the user's Allow once or Deny (docs/spec/ai.md,
   * Confirming destructive actions); answered with `confirm(id, allow)`.
   */
  confirm?: AgentConfirmRequest | null
  /**
   * Copy prompt: the last prompt a Send built, and whether it reached the clipboard; the
   * panel shows it in its dialog, a new `id` for each Send (docs/spec/ai-copy-prompt.md).
   */
  prompt?: { id: number; text: string; copied: boolean } | null
}
export interface AgentConfirmRequest {
  id: string
  /** The tool's name, as on its activity row. */
  tool: string
  /** What the call would do; null when the editor could not check it (fail closed). */
  notice: DestructiveNotice | null
  /** The desktop app asks it in its own dialog: the panel only says the agent waits. */
  inDialog?: boolean
}
export interface AgentSession {
  readonly snapshot: AgentSessionSnapshot
  /**
   * A local agent's session (docs/spec/ai-acp.md): it edits through the live tools, so its
   * run does not hold the tab against them.
   */
  readonly local?: true
  /** A copy-prompt session (docs/spec/ai-copy-prompt.md): Send copies a prompt, nothing is sent. */
  readonly copiesPrompt?: true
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
