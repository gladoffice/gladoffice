// SPDX-License-Identifier: Apache-2.0
/**
 * Run budget (docs/spec/ai.md, Run budget): a run that has gone on for long without the
 * user is asked to finish and ask whether to continue. The loop's turn limit stays the
 * hard bound; this only keeps vague requests from running unbounded.
 */
import type { AgentMessage } from '@gladoffice/agent-core'

/** Tool calls since the user's newest message before the run is asked to stop. */
const MAX_TOOL_CALLS = 25
/** Turns with a render, check or audit call (look, fix, look again) before it is asked. */
const MAX_LOOK_TURNS = 3
const LOOK = /(^|_)(render|check|audit)$/

export const RUN_BUDGET_NOTE =
  '[Run budget] This run has gone on for a while without the user. Do not call more tools now: say briefly what is done and what is left, and ask the user whether to continue.'

/**
 * The messages to send: unchanged, or over the budget a copy whose newest tool output
 * ends with the note. The history itself is never changed, so its cached prefix stays.
 */
export function withRunBudget(messages: AgentMessage[]): AgentMessage[] {
  let calls = 0
  let looks = 0
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]!
    if (message.role === 'user') break
    if (message.role !== 'assistant' || !message.toolCalls?.length) continue
    calls += message.toolCalls.length
    if (message.toolCalls.some((call) => LOOK.test(call.name))) looks++
  }
  const last = messages.at(-1)
  if ((calls < MAX_TOOL_CALLS && looks < MAX_LOOK_TURNS) || last?.role !== 'tool') return messages
  const results = last.results.map((result, i, all) =>
    i === all.length - 1 ? { ...result, output: `${result.output}\n\n${RUN_BUDGET_NOTE}` } : result,
  )
  return [...messages.slice(0, -1), { ...last, results }]
}
