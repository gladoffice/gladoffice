// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The agent loop's option, event and result types (loop.ts).
import type { AgentSkill } from './skill'
import type { AgentImage, AgentPhase, AgentToolCall, AgentTransport, ToolExecution } from './types'

export interface ToolExecutedEvent<TSnapshot> {
  call: AgentToolCall
  execution: ToolExecution
  /**
   * Snapshot captured just before this tool ran; present only on the first
   * mutating tool of a run (hook for one-click rollback UIs).
   */
  snapshotBefore?: TSnapshot | undefined
}

export interface AgentRunResult {
  /** final assistant text of the run ('' when cut off) */
  text: string
  cancelled: boolean
  /** true when maxTurns was reached; text is the partial answer from the no-tools finalizing turn */
  turnLimit: boolean
  /** the final turn hit the token limit (stop_reason max_tokens): text is incomplete; set only when true */
  truncated?: boolean
}

export interface AgentLoopEvents<TSnapshot> {
  /** cumulative assistant text of the current turn (call per delta) */
  onText?(text: string): void
  /** what the model is doing before visible text: thinking, writing a tool call */
  onPhase?(phase: AgentPhase): void
  /** a tool is about to execute (UI shows a live "running" indicator; onToolExecuted always follows) */
  onToolStart?(call: AgentToolCall): void
  onToolExecuted?(event: ToolExecutedEvent<TSnapshot>): void
  /** a turn requested tools and they ran; the loop is going back to the model */
  onTurnEnd?(): void
  onDone?(result: AgentRunResult): void
  onError?(error: string): void
}

/** Context compaction config (budget tracked in UTF-8 bytes rather than message count) */
export interface CompactionOptions {
  /** History size that triggers compaction (UTF-8 bytes, default 256KB) */
  maxBytes?: number
  /** Size of recent messages kept after compaction (bytes, default 96KB, cut at a user boundary) */
  keepRecentBytes?: number
  /** Disable LLM summarization and use only the mechanical digest (for tests/offline) */
  disableLlmSummary?: boolean
  /**
   * History length (messages) that also triggers compaction at a run's start; the kept
   * part then holds at most half of it. Without it only `maxHistory` bounds the count,
   * by dropping old turns unsummarized.
   */
  maxMessages?: number
}

export interface AgentLoopOptions<TSnapshot = unknown> {
  transport: AgentTransport
  skill: AgentSkill
  events?: AgentLoopEvents<TSnapshot>
  /** hard cap on model round-trips per run (default DEFAULT_MAX_TURNS) */
  maxTurns?: number
  /** history cap in messages, trimmed at user-turn boundaries (default 40) */
  maxHistory?: number
  /** Context compaction; false disables it (enabled by default with default thresholds) */
  compaction?: CompactionOptions | false
  /**
   * Whether a transport error says that the request was too large for the model: the loop then
   * makes the conversation smaller and sends it again (docs/spec/ai.md, Provider limits).
   */
  tooLarge?(error: string): boolean
  /** capture rollback state; invoked right before tools run (see snapshotBefore) */
  captureSnapshot?(): TSnapshot
  /** wrap instruction + skill context into the user message text */
  formatUserMessage?(instruction: string, context: string): string
  /** appended to the system prompt each turn (e.g. reply-language directive following the UI language) */
  systemSuffix?(): string
  /**
   * Review before finishing (docs/spec/ai.md, Style and self-review in the dock): asked
   * when the model gives its final answer after the run changed the document (since the
   * run began or the previous round). A returned turn is sent as a user message marked
   * REVIEW_PREFIX and the run goes on; null ends the run. `round` counts from 1; the
   * caller bounds the rounds. A run that ends otherwise after a round changed the document
   * asks once more and ignores the result, so the caller can keep the better version.
   */
  review?(
    round: number,
    signal?: AbortSignal,
  ): AgentReviewTurn | null | Promise<AgentReviewTurn | null>
}

/** What a review round sends the model: its findings and, for a model that reads them, pictures. */
export interface AgentReviewTurn {
  text: string
  images?: AgentImage[]
  /**
   * The last round (over the run budget): the model gets one more turn, then a closing
   * note and a request without tools end the run; the hook is not asked again.
   */
  final?: boolean
}
