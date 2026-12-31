// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { boundToolImages, imagesLeftOut } from './images'
import type { ExecutedToolCall } from './skill'
import type {
  AgentImage,
  AgentMessage,
  AgentStreamHandle,
  AgentToolCall,
  AgentToolResult,
  ToolExecution,
} from './types'
import type { AgentLoopOptions, AgentReviewTurn } from './loop-types'
import { missingRequiredFields, invalidArgumentFields } from './loop-args'
import {
  MAX_IDENTICAL_TURNS,
  MAX_ALL_ERROR_TURNS,
  EMPTY_STREAM_RETRY_DELAYS_MS,
  TOOL_ARGS_DROP_MARK,
  TOOL_ARGS_DROP_RETRIES,
  TURN_LIMIT_NOTE,
  TOOL_ABORTED_OUTPUT,
  TOOL_ABORTED,
  awaitToolOrAbort,
  COMPLETED_VIA_TOOLS_TEXT,
  STOPPED_NOTE,
  FAILED_NOTE,
  runtimePreamble,
  sanitizeAgentPayload,
} from './loop-notes'
import {
  SUMMARIZE_SYSTEM,
  cutToolOutput,
  foldedInto,
  messageSize,
  shrinkHistory,
  capHistoryImages,
  historySize,
  mechanicalDigest,
} from './loop-history'
export type {
  ToolExecutedEvent,
  AgentRunResult,
  AgentLoopEvents,
  CompactionOptions,
  AgentLoopOptions,
  AgentReviewTurn,
} from './loop-types'
export { missingRequiredFields, invalidArgumentFields } from './loop-args'
export {
  TOOL_ABORTED_OUTPUT,
  COMPLETED_VIA_TOOLS_TEXT,
  STOPPED_NOTE,
  FAILED_NOTE,
  runtimePreamble,
  sanitizeAgentPayload,
} from './loop-notes'
export { isCompactionSummary } from './loop-history'

/** Sent after the fixing turn of a last review round; the request that follows has no tools. */
export const REVIEW_CLOSING_NOTE =
  '[System] The review is over and this run must end now; no more tools may be called. Say briefly what is done and what is left.'
/** The first line of every review message; such a message is not the user's own. */
export const REVIEW_PREFIX = '[Review before finishing]'
const isReview = (message: AgentMessage): boolean =>
  message.role === 'user' && message.text.startsWith(REVIEW_PREFIX)
/** Review pictures are context for one round only. */
function dropReviewImages(messages: AgentMessage[]): AgentMessage[] {
  return messages.map((m) =>
    isReview(m) && m.role === 'user' && m.images ? { role: 'user', text: m.text } : m,
  )
}

const COMPACT_MAX_BYTES = 256 * 1024
const COMPACT_KEEP_RECENT_BYTES = 96 * 1024
/** Pre-truncation of each tool output in the summary request (the compaction request itself must not blow up on huge outputs) */
const SUMMARIZE_TOOL_OUTPUT_MAX = 2_000
const SUMMARIZE_TIMEOUT_MS = 30_000
/** When over budget mid-run, keep the last N tool messages verbatim and truncate earlier outputs */
const STALE_TOOL_KEEP_RECENT = 2

/** Unified turn budget across the suite's chat panels (apps may still override per loop) */
export const DEFAULT_MAX_TURNS = 100

/** Numbers each turn's calls. Never starts again: a tool may know its caller across messages. */
let turnsWritten = 0

/** Cap on consecutive turns whose tool input was all unusable (a turn that executes a call resets it); abort beyond it (keeps the model from burning turns on bad JSON) */
const MAX_INPUT_PARSE_RETRIES = 3

/**
 * Generic ReAct loop: user message -> model turn (text + tool calls) ->
 * execute tools -> feed results back -> repeat until the model answers with
 * plain text. History persists across runs, so follow-up questions work.
 */
export class AgentLoop<TSnapshot = unknown> {
  private readonly options: AgentLoopOptions<TSnapshot>
  private history: AgentMessage[] = []
  private handle: AgentStreamHandle | null = null
  private running = false
  private cancelled = false
  private turns = 0
  /** The date line of the current run's system prompt (runtimePreamble, captured at run start). */
  private runDate = runtimePreamble().trim()
  /** Finalizing turn after hitting the turn limit: no tools, let the model answer from what it has read */
  private finalizing = false
  private mutationSeen = false
  private inputParseFails = 0
  /** signature (text + tool calls) of the previous turn, for the identical-turn guard */
  private lastTurnSig = ''
  private identicalTurns = 0
  private allErrorTurns = 0
  private turnStopReason: string | null = null
  private turnText = ''
  private turnReasoning = ''
  private toolCalls: AgentToolCall[] = []
  /** tools actually executed during this run, fed to skill.verifyResponse */
  private executedCalls: ExecutedToolCall[] = []
  /** verifyResponse may force one extra corrective turn per run — never more */
  private verifyRetryUsed = false
  /** review rounds asked in this run, and whether the document changed since the last */
  private reviewRounds = 0
  private changedSinceReview = false
  /** a last round was sent: no more rounds; after the next tool turn the run closes */
  private reviewDone = false
  private closeAfterTurn = false
  /** the closing request: no tools */
  private closing = false
  /** user message of the in-flight run; a failed run rolls it (and everything after) back out of history */
  private runUserMsg: AgentMessage | null = null
  /** what came before it, when this run folded that for a model it was too large for */
  private unfolded: AgentMessage[] | null = null
  /** invalidates stale transport callbacks after cancel/reset */
  private generation = 0
  /** per-run abort: aborted on cancel(); long tools (e.g. generate_deck) use it to break internal loops */
  private abortController: AbortController | null = null

  constructor(options: AgentLoopOptions<TSnapshot>) {
    this.options = options
  }

  get busy(): boolean {
    return this.running
  }

  get messages(): readonly AgentMessage[] {
    return this.history
  }

  /**
   * Seed the conversation with restored history (e.g. transcript reloaded from
   * disk when a document reopens), so follow-up instructions keep their context.
   * No-op unless the loop is idle with an empty history.
   * Old messages over the compaction budget fold into a mechanical digest
   * (no LLM request on restore, guaranteeing zero latency).
   */
  restore(messages: readonly AgentMessage[], options: { deferCompaction?: boolean } = {}): void {
    if (this.running || this.history.length > 0 || messages.length === 0) return
    // Edits-only runs persist an assistant message with no text; give it a placeholder
    // so the turn stays paired and providers never see an empty assistant content block.
    // Turn-limit notes persisted by older builds are stripped: they are stale
    // directives ("no more tools may be called") that poison every later run.
    // An assistant turn with tool calls and no text stays as it was sent: rewriting
    // it would change the prefix the provider cached for the previous run.
    const normalized = messages
      .filter((m) => !(m.role === 'user' && m.text === TURN_LIMIT_NOTE))
      .map((m) =>
        m.role === 'assistant' && !m.text && !m.toolCalls?.length
          ? { ...m, text: COMPLETED_VIA_TOOLS_TEXT }
          : m,
      )
    // Unanswered user messages (a failed or interrupted run persisted them without a
    // reply) must not re-enter the model context: trailing ones would pair with the
    // next instruction as one turn, adjacent ones read as a combined instruction
    const answered = normalized.filter(
      (m, i) => m.role !== 'user' || (normalized[i + 1] && normalized[i + 1]!.role !== 'user'),
    )
    // An assistant message whose tool calls never received results (a run interrupted
    // between the model's tool call and its execution) would reach the provider as
    // unpaired tool_calls and 400 the next turn. Pair each orphan call with an
    // isError result — the same signal the cancel path synthesizes — so the
    // transcript stays valid and the model can retry the call.
    const paired: AgentMessage[] = []
    for (let i = 0; i < answered.length; i++) {
      const m = answered[i]!
      paired.push(m)
      if (m.role === 'assistant' && m.toolCalls?.length && answered[i + 1]?.role !== 'tool') {
        paired.push({
          role: 'tool',
          results: m.toolCalls.map((call) => ({
            id: call.id,
            name: call.name,
            output: TOOL_ABORTED_OUTPUT,
            isError: true,
          })),
        })
      }
    }
    this.history = paired
    if (this.history.length === 0) return
    // the next run's start compacts (with the model's summary) and trims instead
    if (options.deferCompaction) return
    if (this.compactionEnabled()) {
      const { maxBytes, keepRecentBytes } = this.compactBudget()
      if (historySize(this.history) > maxBytes) {
        const cut = this.findCompactCut(keepRecentBytes)
        if (cut > 0) {
          const digest = mechanicalDigest(this.history.slice(0, cut))
          this.history = [...foldedInto(digest), ...this.history.slice(cut)]
        }
      }
    }
    this.trimHistory()
  }

  /** images: inline attachments for this user turn (vision input; see AgentImage) */
  run(instruction: string, images?: AgentImage[]): void {
    if (this.running || !instruction) return
    this.running = true
    this.cancelled = false
    this.turns = 0
    this.runDate = runtimePreamble().trim()
    this.finalizing = false
    this.mutationSeen = false
    this.inputParseFails = 0
    this.lastTurnSig = ''
    this.identicalTurns = 0
    this.allErrorTurns = 0
    this.executedCalls = []
    this.verifyRetryUsed = false
    this.reviewRounds = 0
    this.changedSinceReview = false
    this.reviewDone = false
    this.closeAfterTurn = false
    this.closing = false
    this.abortController = new AbortController()
    // buildContext and formatUserMessage are consumer-supplied and run before any
    // turn exists, so a throw here would escape run() with `running` still true:
    // the guard at the top then drops every later message silently, cancel()
    // no-ops, and only reset() frees the loop. composeSkills fans buildContext out
    // to every sub-skill, each of which reads the live document, so a document
    // mid-transition is enough to wedge the panel. The user message was never
    // pushed, so the rollback in failRun() is a no-op and only the report matters.
    try {
      const context = this.options.skill.buildContext?.() ?? ''
      const format =
        this.options.formatUserMessage ??
        ((instr: string, ctx: string) => (ctx ? `${instr}\n\n${ctx}` : instr))
      const userMsg: AgentMessage = {
        role: 'user',
        text: format(instruction, context),
        ...(images?.length ? { images } : {}),
      }
      void this.beginRun(userMsg)
    } catch (err) {
      this.failRun(err instanceof Error ? err.message : String(err))
    }
  }

  /** Compact (if needed), push the user message, then start the turn. Compaction failure doesn't block the run. */
  private async beginRun(userMsg: AgentMessage): Promise<void> {
    const generation = this.generation
    try {
      await this.maybeCompact()
    } catch {
      // Proceed with the run even if compaction fails (an over-budget history only costs more, it's still correct)
    }
    if (generation !== this.generation) return // reset during compaction
    if (this.cancelled) {
      this.running = false
      this.options.events?.onDone?.({ text: '', cancelled: true, turnLimit: false })
      return
    }
    // Leftover unanswered user message (a previous run failed before replying):
    // drop it so the model never sees two adjacent user turns as one combined instruction
    while (this.history.at(-1)?.role === 'user') this.history.pop()
    this.trimHistory()
    // Reasoning echo only matters inside a run's own tool loop; drop it from
    // finished runs so it stops costing tokens on every later request.
    this.history = dropReviewImages(this.history).map((m) =>
      m.role === 'assistant' && m.reasoning ? { ...m, reasoning: undefined } : m,
    )
    if (userMsg.role === 'user') {
      userMsg = { ...userMsg, text: sanitizeAgentPayload(userMsg.text) }
    }
    this.runUserMsg = userMsg
    this.unfolded = null
    this.history.push(userMsg)
    this.startTurn()
  }

  /**
   * A run failed: remove its user message and every message after it, so the
   * failed instruction can't be silently re-executed by the next run.
   */
  private rollbackFailedRun(): void {
    const msg = this.runUserMsg
    this.runUserMsg = null
    if (!msg) return
    let i = this.history.lastIndexOf(msg)
    if (i < 0) return
    if (this.unfolded) {
      this.history = [...this.unfolded, ...this.history.slice(i)]
      i = this.unfolded.length
    }
    // A run whose tools already changed the document keeps its calls and results,
    // closed by a failure marker, so the next run knows what was done. Any other
    // failed run leaves no trace.
    if (!this.mutationSeen) {
      this.history.splice(i)
      return
    }
    while (this.history.at(-1)?.role === 'user') this.history.pop()
    this.pairOpenToolCalls()
    this.history.push({ role: 'assistant', text: FAILED_NOTE })
  }

  /** Answer the last assistant turn's tool calls that got no results (an interrupted turn). */
  private pairOpenToolCalls(): void {
    const last = this.history.at(-1)
    if (last?.role !== 'assistant' || !last.toolCalls?.length) return
    this.history.push({
      role: 'tool',
      results: last.toolCalls.map((call) => ({
        id: call.id,
        name: call.name,
        output: TOOL_ABORTED_OUTPUT,
        isError: true,
      })),
    })
  }

  // ── Context compaction: fold old conversation into a summary, keep recent messages verbatim ──

  private compactionEnabled(): boolean {
    return this.options.compaction !== false
  }

  private compactBudget(): { maxBytes: number; keepRecentBytes: number } {
    const opt = this.options.compaction === false ? undefined : this.options.compaction
    return {
      maxBytes: opt?.maxBytes ?? COMPACT_MAX_BYTES,
      keepRecentBytes: opt?.keepRecentBytes ?? COMPACT_KEEP_RECENT_BYTES,
    }
  }

  /**
   * Find the compaction cut at a user boundary: accumulate from the tail up to keepRecentBytes.
   * Returns the start index of the kept segment; if no suitable boundary exists,
   * fall back to keeping the last user turn.
   */
  private findCompactCut(keepRecentBytes: number): number {
    let kept = 0
    let cut = -1
    for (let i = this.history.length - 1; i >= 0; i--) {
      kept += messageSize(this.history[i]!)
      if (kept > keepRecentBytes && cut >= 0) break
      if (this.history[i]!.role === 'user') cut = i
    }
    if (cut < 0) {
      for (let i = this.history.length - 1; i >= 0; i--) {
        if (this.history[i]!.role === 'user') return i
      }
    }
    return cut
  }

  private async maybeCompact(): Promise<void> {
    if (!this.compactionEnabled()) return
    const { maxBytes, keepRecentBytes } = this.compactBudget()
    const maxMessages =
      this.options.compaction === false ? undefined : this.options.compaction?.maxMessages
    const overCount = maxMessages !== undefined && this.history.length > maxMessages
    if (historySize(this.history) <= maxBytes && !overCount) return
    let cut = this.findCompactCut(keepRecentBytes)
    if (overCount) {
      // keep at most half the count: the first user turn of the newest half
      let start = this.history.length - Math.floor(maxMessages / 2)
      while (start < this.history.length && this.history[start]!.role !== 'user') start++
      if (start < this.history.length) cut = Math.max(cut, start)
    }
    if (cut <= 0) return // no foldable prefix
    const generation = this.generation
    const dropped = this.history.slice(0, cut)
    const opt = this.options.compaction === false ? undefined : this.options.compaction
    let summary: string | null = null
    if (!opt?.disableLlmSummary) summary = await this.summarizeViaLlm(dropped)
    // A reset may have cleared history or started a new conversation while
    // the summary was pending. Discard its result before touching that history.
    if (generation !== this.generation) return
    if (!summary) summary = mechanicalDigest(dropped)
    this.history = [...foldedInto(summary), ...this.history.slice(cut)]
  }

  /** Hand the folded conversation to the model for a summary; returns null on failure/timeout (falls back to the mechanical digest). */
  private summarizeViaLlm(dropped: readonly AgentMessage[]): Promise<string | null> {
    // Slim down the summary request itself: pre-truncate tool outputs, strip images
    const slim: AgentMessage[] = dropped.map((m) => {
      if (m.role === 'tool') {
        return {
          role: 'tool' as const,
          results: m.results.map(({ images: _images, ...r }) => ({
            ...r,
            output: r.output.slice(0, SUMMARIZE_TOOL_OUTPUT_MAX),
          })),
        }
      }
      if (m.role === 'user' && m.images?.length) return { role: 'user' as const, text: m.text }
      return m
    })
    return new Promise((resolve) => {
      let text = ''
      let settled = false
      let handle: AgentStreamHandle | null = null
      const finish = (v: string | null) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(v)
      }
      const timer = setTimeout(() => {
        finish(null)
        handle?.cancel()
      }, SUMMARIZE_TIMEOUT_MS)
      try {
        // Attach to this.handle so cancel() can abort the summary request when the user clicks stop
        handle = this.options.transport.stream(
          {
            system: SUMMARIZE_SYSTEM,
            messages: [
              ...slim,
              { role: 'user', text: 'Compress the conversation above as instructed.' },
            ],
            tools: [],
          },
          {
            onDelta: (t) => {
              if (settled) return
              text += t
            },
            onToolCall: () => {
              /* the summary turn gets no tools */
            },
            onDone: () => finish(text.trim() || null),
            onError: () => finish(null),
          },
        )
        this.handle = handle
      } catch {
        finish(null)
      }
    })
  }

  /**
   * When over budget mid-run (between tool turns), truncate stale tool outputs:
   * keep structure (tool_use/tool_result pairs intact), cut content only,
   * and keep the most recent N verbatim.
   */
  private squashStaleToolOutputs(): void {
    if (!this.compactionEnabled()) return
    const { maxBytes } = this.compactBudget()
    if (historySize(this.history) <= maxBytes) return
    let recent = 0
    for (let i = this.history.length - 1; i >= 0; i--) {
      const m = this.history[i]!
      if (m.role !== 'tool') continue
      recent++
      if (recent <= STALE_TOOL_KEEP_RECENT) continue
      m.results = m.results.map(cutToolOutput)
    }
  }

  cancel(): void {
    if (!this.running) return
    this.cancelled = true
    // abort lets long tools mid-execution (internal LLM loops etc.) stop promptly
    this.abortController?.abort()
    // the transport emits onDone after aborting, which finalizes the run
    this.handle?.cancel()
  }

  /** drop the conversation (e.g. when a different document is opened) */
  reset(): void {
    this.generation++
    this.abortController?.abort()
    this.handle?.cancel()
    this.handle = null
    this.running = false
    this.cancelled = false
    this.history = []
    this.runUserMsg = null
  }

  /**
   * Terminal failure path for the callback guard sites: clear `running` (or
   * every later message is silently dropped, and even cancel() no-ops), roll
   * the failed instruction back out of history so no orphaned tool_use is left
   * behind, then report. onError is the consumer's last callback, so a throw
   * from it must not escape and wedge the loop a second time.
   */
  private failRun(message: string): void {
    this.running = false
    this.rollbackFailedRun()
    try {
      this.options.events?.onError?.(message)
    } catch {
      // nothing left to notify
    }
  }

  /**
   * finishTurn() runs consumer-supplied callbacks (onToolStart, onToolExecuted
   * with its snapshotBefore, onTurnEnd, onDone) and the captureSnapshot hook.
   * Its promise is discarded, so a throw from any of them would escape as an
   * unhandled rejection and leave `running` true forever. Same terminal-state
   * guarantee as the tools-getter guard in startTurn().
   */
  private settleTurn(): void {
    void this.finishTurn().catch((err: unknown) => {
      this.failRun(err instanceof Error ? err.message : String(err))
    })
  }

  /** Runs at run boundaries only (restore / before a new user message): a long run's tail is all assistant/tool messages, and cutting mid-run would empty the request. */
  private trimHistory(): void {
    const max = this.options.maxHistory ?? 40
    if (this.history.length <= max) return
    // cut only at a user message so tool_use/tool_result pairs stay intact
    let i = this.history.length - max
    while (i < this.history.length && this.history[i]!.role !== 'user') i++
    if (i >= this.history.length) return // no user boundary in the window: keep history over budget
    const next = this.history.slice(i)
    if (this.runUserMsg && !next.includes(this.runUserMsg)) return
    this.history = next
  }

  private startTurn(retriesUsed = 0): void {
    const generation = this.generation
    this.turnText = ''
    this.turnReasoning = ''
    this.toolCalls = []
    this.turnStopReason = null
    // Some transports emit an extra onDone after cancel — this turn may finalize only once
    let settled = false
    try {
      this.handle = this.options.transport.stream(
        {
          // Stable first, date last: providers cache the longest unchanged prefix.
          system:
            this.options.skill.systemPrompt +
            (this.options.systemSuffix?.() ?? '') +
            '\n\n' +
            this.runDate,
          messages: [...this.history],
          tools: this.finalizing || this.closing ? [] : this.options.skill.tools,
        },
        {
          onDelta: (text) => {
            if (generation !== this.generation || settled) return
            this.turnText += text
            try {
              this.options.events?.onText?.(this.turnText)
            } catch (err) {
              // A transport drives onDelta from its own async event handler
              // (see the Electron IPC transport), so this throw never reaches
              // the try/catch around stream() below.
              settled = true
              this.failRun(err instanceof Error ? err.message : String(err))
            }
          },
          onReasoning: (text) => {
            if (generation !== this.generation || settled) return
            this.turnReasoning += text
          },
          onPhase: (phase) => {
            if (generation !== this.generation || settled) return
            try {
              this.options.events?.onPhase?.(phase)
            } catch {
              /* A status line cannot end the run. */
            }
          },
          onToolCall: (call) => {
            if (generation !== this.generation || settled) return
            this.toolCalls.push(call)
          },
          onStopReason: (reason) => {
            if (generation !== this.generation || settled) return
            this.turnStopReason = reason
          },
          onDone: () => {
            if (generation !== this.generation || settled) return
            settled = true
            this.settleTurn()
          },
          onError: (error) => {
            if (generation !== this.generation || settled) return
            settled = true
            // The no-partial-output guard keeps the empty-stream retry idempotent (an
            // empty stream never emits deltas, but a mislabeled error must not replay
            // a turn whose text/tool calls the UI already saw). A dropped tool-argument
            // stream may have shown text first; that text is simply re-rendered.
            const emptyDelay = EMPTY_STREAM_RETRY_DELAYS_MS[retriesUsed]
            const retryEmpty =
              emptyDelay !== undefined &&
              error.includes('(empty stream)') &&
              !this.turnText &&
              this.toolCalls.length === 0
            const retryDrop =
              retriesUsed < TOOL_ARGS_DROP_RETRIES &&
              error.includes(TOOL_ARGS_DROP_MARK) &&
              this.toolCalls.length === 0
            const smaller =
              !this.turnText && this.toolCalls.length === 0 && this.options.tooLarge?.(error)
                ? shrinkHistory(this.history, this.runUserMsg)
                : null
            if (smaller) {
              this.unfolded ??= this.history.slice(0, this.history.lastIndexOf(this.runUserMsg!))
              this.history = smaller
            }
            const delay = smaller ? 0 : retryEmpty ? emptyDelay : EMPTY_STREAM_RETRY_DELAYS_MS[0]
            if ((retryEmpty || retryDrop || smaller) && !this.cancelled) {
              setTimeout(() => {
                if (generation !== this.generation) return
                // Stopped during the backoff window: finalize like a normal cancel
                if (this.cancelled) {
                  this.settleTurn()
                  return
                }
                this.startTurn(retriesUsed + 1)
              }, delay)
              return
            }
            this.running = false
            this.rollbackFailedRun()
            this.options.events?.onError?.(error)
          },
        },
      )
    } catch (err) {
      // A skill's tools getter (a duplicate name in a composed skill) can throw
      // before any callback runs: this keeps the run from staying busy forever.
      this.running = false
      this.rollbackFailedRun()
      this.options.events?.onError?.(err instanceof Error ? err.message : String(err))
    }
  }

  private async finishTurn(): Promise<void> {
    const { events, skill, captureSnapshot } = this.options
    const toolCalls = this.toolCalls

    // Claimed-action guard: before accepting a final text turn, let the skill
    // check the claims in it against the tools that actually ran this run.
    // A returned correction forces one more model turn (tools stay available,
    // so the model can perform the missing action or reword its claim).
    if (toolCalls.length === 0 && !this.cancelled && !this.finalizing && !this.closing) {
      // snapshot copy: the live array keeps growing if the corrective turn
      // runs more tools, and the hook must see the state at check time
      const generation = this.generation
      const correction =
        !this.verifyRetryUsed && this.turnText && skill.verifyResponse
          ? await awaitToolOrAbort(
              skill.verifyResponse(this.turnText, [...this.executedCalls]),
              this.abortController?.signal,
            )
          : null
      if (generation !== this.generation) return
      if (correction && correction !== TOOL_ABORTED && !this.cancelled) {
        this.verifyRetryUsed = true
        this.history.push({ role: 'assistant', text: this.turnText })
        this.history.push({ role: 'user', text: correction })
        // No onTurnEnd here: UIs use it to seal the current assistant bubble,
        // which would keep the rejected claim visible. Without it, the
        // corrective turn's cumulative onText overwrites the bubble in place.
        this.startTurn()
        return
      }
      // Review before finishing: the run changed the document since it began or the
      // last round, so the caller may check the result and send its findings back.
      if (this.options.review && this.changedSinceReview && !this.reviewDone && !this.cancelled) {
        this.changedSinceReview = false
        let turn: AgentReviewTurn | null | typeof TOOL_ABORTED
        try {
          turn = await awaitToolOrAbort(
            this.options.review(++this.reviewRounds, this.abortController?.signal),
            this.abortController?.signal,
          )
        } catch {
          turn = null // a failed review never fails the run
        }
        if (generation !== this.generation) return
        if (turn && turn !== TOOL_ABORTED && !this.cancelled) {
          if (turn.final) {
            this.reviewDone = true
            this.closeAfterTurn = true
          }
          this.history = dropReviewImages(this.history)
          this.history.push({
            role: 'assistant',
            text: this.turnText || COMPLETED_VIA_TOOLS_TEXT,
            ...(this.turnReasoning ? { reasoning: this.turnReasoning } : {}),
          })
          this.history.push({
            role: 'user',
            text: `${REVIEW_PREFIX}\n${turn.text}`,
            ...(turn.images?.length ? { images: turn.images } : {}),
          })
          // the answer before the round stays in the transcript
          events?.onTurnEnd?.()
          this.startTurn()
          return
        }
      }
    }

    // final turn: no tools requested, the user stopped the run, or the
    // no-tools finalizing turn after hitting the limit
    // (a cancelled turn drops its tool calls — no results would follow)
    if (toolCalls.length === 0 || this.cancelled || this.finalizing || this.closing) {
      // The turn-limit note has served its purpose once the finalizing turn
      // ends. Left in history it would tell every later run "no more tools may
      // be called" — a stale directive models obey (or worse, echo verbatim
      // over and over; see public issue about BYOK models repeating it).
      // A run ending after a review round changed the document (the last round's closing
      // turn, the turn limit) asks the hook once more, only so the caller can keep the better
      // version; what it returns is not sent (docs/spec/ai.md, Review before finishing).
      if (
        this.options.review &&
        this.reviewRounds > 0 &&
        this.changedSinceReview &&
        !this.cancelled
      ) {
        this.changedSinceReview = false
        const generation = this.generation
        try {
          await awaitToolOrAbort(
            this.options.review(++this.reviewRounds, this.abortController?.signal),
            this.abortController?.signal,
          )
        } catch {
          // a failed review never fails the run
        }
        if (generation !== this.generation) return
      }
      if (this.finalizing || this.closing) {
        for (let i = this.history.length - 1; i >= 0; i--) {
          const m = this.history[i]!
          if (m.role === 'user' && (m.text === TURN_LIMIT_NOTE || m.text === REVIEW_CLOSING_NOTE)) {
            this.history.splice(i, 1)
            break
          }
        }
      }
      // Models often end a tool-using run with an empty text turn ("I'm done").
      // Leaving assistant text empty in history then poisons the next user
      // prompt: Anthropic rejects empty content arrays, Gemini rejects empty
      // parts, and OpenAI-compatible routes send content:null with no tool_calls —
      // all of which make follow-up turns fail or return empty again (see
      // gladoffice#12 / #22: first prompt works, second shows "no summary").
      // Same normalization as restore(), applied unconditionally: cancelled and
      // read-only empty turns poison follow-ups just the same. onDone still
      // reports the raw turn text so app UIs keep their localized fallbacks
      // instead of surfacing this English placeholder.
      // A stopped run says so: the next run must not take the task for done.
      this.history.push({
        role: 'assistant',
        text: this.cancelled
          ? this.turnText
            ? `${this.turnText}\n\n${STOPPED_NOTE}`
            : STOPPED_NOTE
          : this.turnText || COMPLETED_VIA_TOOLS_TEXT,
      })
      this.running = false
      this.runUserMsg = null
      events?.onDone?.({
        text: this.turnText,
        cancelled: this.cancelled,
        turnLimit: this.finalizing,
        // set only when true so exact-shape consumers/tests stay unaffected
        ...(this.turnStopReason === 'max_tokens' && !this.cancelled ? { truncated: true } : {}),
      })
      return
    }

    // Strip turn-local execution hints (inputError/truncated) from the stored
    // history: they are not model context, and transports with strict message
    // schemas (the Electron IPC bridge) reject unknown tool-call keys when the
    // history is echoed back on the next turn. The OpenAI-compatible stream
    // paths attach `inputError: undefined` on every parsed call, so without
    // this the second turn of any custom-provider agent run fails validation.
    this.history.push({
      role: 'assistant',
      text: this.turnText,
      toolCalls: toolCalls.map(({ id, name, input, signature }) => ({
        id,
        name,
        input,
        ...(signature ? { signature } : {}),
      })),
      // interleaved-thinking models degrade in tool loops unless their reasoning is echoed back
      ...(this.turnReasoning ? { reasoning: this.turnReasoning } : {}),
    })
    const generation = this.generation
    const results: AgentToolResult[] = []
    const turn = ++turnsWritten
    let turnMutated = false
    // unusable-input streak is counted per turn: a batch of empty calls in one
    // turn is one failed attempt, and any executed call in the turn resets it
    let unusableInTurn = false
    let executedInTurn = false
    for (const call of toolCalls) {
      // The user hit stop while an earlier tool was running: skip remaining tools,
      // but fill in paired error results to keep tool_use/tool_result pairs valid for the next request
      if (this.cancelled) {
        results.push({
          id: call.id,
          name: call.name,
          output: '(the user stopped the run; this tool was not executed)',
          isError: true,
        })
        continue
      }
      // Unusable input (truncated by the token limit, or JSON that failed to parse):
      // don't execute; feed a targeted error back so the model retries correctly
      const tool = skill.tools.find((t) => t.name === call.name)
      const unreadable = call.truncated || call.inputError
      const missing = unreadable ? [] : missingRequiredFields(tool, call.input)
      // A value that contradicts the schema is as unusable as a missing one, and
      // is reported last: telling the model which field is absent is what it needs first.
      const invalid =
        unreadable || missing.length > 0 ? [] : invalidArgumentFields(tool, call.input)
      if (unreadable || missing.length > 0 || invalid.length > 0) {
        unusableInTurn = true
        const output = call.truncated
          ? 'Tool arguments were cut off by the output length limit; the tool was not executed. Split this operation into several smaller tool calls (less content per call) and try again.'
          : call.inputError
            ? `Tool input JSON failed to parse; the tool was not executed: ${call.inputError}\nFix the arguments (make sure quotes inside strings are escaped) and call again.`
            : missing.length > 0
              ? `Tool call ${call.name} is missing the required argument(s) ${missing.map((f) => `"${f}"`).join(', ')}; the tool was not executed. Put the arguments in the tool call itself (not in your reply text) and call again with every required field.`
              : `Tool call ${call.name} got ${invalid.length === 1 ? 'an argument' : 'arguments'} that do not match the tool's input schema — ${invalid.join('; ')}; the tool was not executed. Call again with every value of the declared type and within the declared limits (a number must be a bare JSON number, not a quoted string).`
        results.push({ id: call.id, name: call.name, output, isError: true })
        events?.onToolExecuted?.({
          call,
          execution: { output, isError: true, summary: call.name },
        })
        continue
      }
      executedInTurn = true
      events?.onToolStart?.(call)
      const snapshot = !this.mutationSeen ? captureSnapshot?.() : undefined
      let raced: ToolExecution | typeof TOOL_ABORTED
      try {
        raced = await awaitToolOrAbort(
          skill.executeTool({ ...call, turn }, this.abortController?.signal),
          this.abortController?.signal,
        )
      } catch (e) {
        raced = {
          output: e instanceof Error ? e.message : String(e),
          isError: true,
          summary: call.name,
        }
      }
      if (generation !== this.generation) return // reset while a tool was running
      if (raced === TOOL_ABORTED) {
        const aborted: ToolExecution = {
          output: TOOL_ABORTED_OUTPUT,
          isError: true,
          summary: call.name,
        }
        this.executedCalls.push({ name: call.name, ok: false })
        results.push({ id: call.id, name: call.name, output: aborted.output, isError: true })
        events?.onToolExecuted?.({ call, execution: aborted })
        continue
      }
      const execution = raced
      this.executedCalls.push({ name: call.name, ok: !execution.isError })
      const firstMutation = !!execution.mutated && !this.mutationSeen
      if (execution.mutated) {
        this.mutationSeen = true
        this.changedSinceReview = true
        turnMutated = true
      }
      const { images, omitted } = boundToolImages(execution.images)
      results.push({
        id: call.id,
        name: call.name,
        output: omitted ? `${execution.output}\n${imagesLeftOut(omitted)}` : execution.output,
        isError: execution.isError,
        ...(images.length ? { images } : {}),
      })
      events?.onToolExecuted?.({
        call,
        execution,
        snapshotBefore: firstMutation ? snapshot : undefined,
      })
    }
    this.history.push({ role: 'tool', results })
    capHistoryImages(this.history)
    if (executedInTurn) this.inputParseFails = 0
    else if (unusableInTurn) this.inputParseFails++

    // Cancelled while tools were executing: finish immediately, no further model request
    if (this.cancelled) {
      this.history.push({ role: 'assistant', text: STOPPED_NOTE })
      this.running = false
      this.runUserMsg = null
      events?.onDone?.({ text: this.turnText, cancelled: true, turnLimit: false })
      return
    }

    // Bad-input retries hit the cap: abort instead of burning more turns
    if (this.inputParseFails >= MAX_INPUT_PARSE_RETRIES) {
      this.running = false
      this.rollbackFailedRun()
      events?.onError?.(
        `Tool input was unusable (unparseable, truncated or missing required arguments) ${MAX_INPUT_PARSE_RETRIES} times in a row; retries stopped, please send the request again`,
      )
      return
    }

    // A turn where every tool call failed makes no progress; a long streak
    // (unknown-tool loops from malformed BYOK streams, hallucinated tools)
    // would otherwise burn the whole turn budget re-erroring.
    this.allErrorTurns = results.every((r) => r.isError) ? this.allErrorTurns + 1 : 0
    if (this.allErrorTurns >= MAX_ALL_ERROR_TURNS) {
      this.running = false
      this.rollbackFailedRun()
      events?.onError?.(
        `Every tool call failed for ${MAX_ALL_ERROR_TURNS} turns in a row; the run was stopped. Please send the request again`,
      )
      return
    }

    // Identical-turn guard: a model (typically a weak BYOK/local endpoint)
    // re-emitting the same text, tool calls AND tool outputs is looping, not
    // progressing. Turns that mutated the artifact are exempt (repeating an
    // identical edit is legitimate progress), and changing outputs break the
    // streak (so poll-style tools survive).
    const turnSig = JSON.stringify([
      this.turnText,
      toolCalls.map(({ name, input }) => [name, input]),
      results.map((r) => [r.output, r.images?.map((img) => img.base64.length)]),
    ])
    if (turnSig === this.lastTurnSig && !turnMutated) {
      if (++this.identicalTurns >= MAX_IDENTICAL_TURNS) {
        this.running = false
        this.rollbackFailedRun()
        events?.onError?.(
          'The model kept repeating the exact same turn without making progress; the run was stopped. Please send the request again',
        )
        return
      }
    } else {
      this.lastTurnSig = turnSig
      this.identicalTurns = 0
    }

    this.turns++
    // the fixing turn after a last review round ran: one closing request without tools
    if (this.closeAfterTurn) {
      this.closeAfterTurn = false
      this.closing = true
      this.history.push({ role: 'user', text: REVIEW_CLOSING_NOTE })
    } else if (this.turns >= (this.options.maxTurns ?? DEFAULT_MAX_TURNS)) {
      // Don't throw away the context already gathered: append one no-tools turn for a partial answer
      this.finalizing = true
      this.history.push({ role: 'user', text: TURN_LIMIT_NOTE })
    }
    // Long runs (e.g. page-by-page generation) over budget mid-way: truncate stale tool outputs so each turn doesn't resend a huge payload
    this.squashStaleToolOutputs()
    events?.onTurnEnd?.()
    this.startTurn()
  }
}
