// SPDX-License-Identifier: Apache-2.0
/**
 * Run budget (docs/spec/ai.md, Run budget): a run that has gone on for long without the
 * user is asked to finish and ask whether to continue. The loop's turn limit stays the
 * hard bound; this only keeps vague requests from running unbounded. A run that builds a
 * document counts only after its first full build, so the build itself is never cut short;
 * a full build is judged by what the run added, not by the tool, and a document with empty
 * pages left is still building: each edit starts the count again, and so is a score with bars
 * left to write after the notes an edit wrote (music). A review round (Review
 * before finishing) starts the count again in build mode, except a budget-exempt last one.
 */
import { REVIEW_PREFIX, type AgentMessage } from '@gladoffice/agent-core'
import { LAST_ROUND } from './agent-review'

/** Tool calls since the user's newest message before the run is asked to stop. */
const MAX_TOOL_CALLS = 25
/** Turns with a render, check or audit call (look, fix, look again) before it is asked. */
const MAX_LOOK_TURNS = 3
/** A building run counts only after its first build, with these limits. */
const MAX_BUILD_TOOL_CALLS = 40
const MAX_BUILD_LOOK_TURNS = 6
const LOOK = /(^|_)(render|check|audit)$/
/** A whole-document write: the run is making the document's first version. */
const BUILD = /^(write_\w+|apply_template|create_\w+|deck_build)$/
/** Elements or slides created by the run's edits (design and slides ops) that make a full build. */
const BUILD_CREATED = 8
const CREATED = /"created"\s*:/g
/** An edit's result, and whether it lists pages that are still empty (the design surface). */
const APPLIED = /"applied"\s*:\s*true/
const EMPTY = /"emptyPages"\s*:/
/** A music edit that left bars to write after the notes it wrote: still composing. */
const COMPOSING = /"emptyBars"\s*:/

const userSaid = (message: AgentMessage) =>
  message.role === 'user' && !message.text.startsWith(REVIEW_PREFIX)

export const RUN_BUDGET_NOTE =
  '[Run budget] This run has gone on for a while without the user. Do not call more tools now: say briefly what is done and what is left, and ask the user whether to continue.'

/**
 * The messages to send: unchanged, or over the budget a copy whose newest tool output
 * ends with the note. The history itself is never changed, so its cached prefix stays.
 */
export function withRunBudget(messages: AgentMessage[]): AgentMessage[] {
  // the user's newest own message: a review round's message is the run's, not theirs
  let start = messages.length
  while (start > 0 && !userSaid(messages[start - 1]!)) start--
  let calls = 0
  let looks = 0
  let built = false
  // a page-by-page build with empty pages left: each edit starts the count again
  let filling = false
  let created = 0
  for (const message of messages.slice(start)) {
    if (message.role === 'user') {
      // a review round starts the count again with the build limits; a last round does not
      if (message.text.includes(`\n${LAST_ROUND}`)) continue
      built = true
      calls = 0
      looks = 0
      continue
    }
    if (message.role === 'tool') {
      // a score being composed bars at a time: each such edit starts the count again
      if (message.results.some((result) => !result.isError && COMPOSING.test(result.output))) {
        built = true
        calls = 0
        looks = 0
        continue
      }
      // edits that added enough content are the first full build, whatever the tool
      if (built && !filling) continue
      let edited = false
      let empty = false
      for (const result of message.results) {
        if (result.isError) continue
        created += result.output.match(CREATED)?.length ?? 0
        if (APPLIED.test(result.output)) {
          edited = true
          empty = EMPTY.test(result.output)
        }
      }
      if (edited && created >= BUILD_CREATED) {
        built = true
        filling = empty
        calls = 0
        looks = 0
      }
      continue
    }
    if (message.role !== 'assistant' || !message.toolCalls?.length) continue
    if ((!built || filling) && message.toolCalls.some((call) => BUILD.test(call.name))) {
      // the reads before the build and the build itself are free
      built = true
      filling = false
      calls = 0
      looks = 0
      continue
    }
    calls += message.toolCalls.length
    if (message.toolCalls.some((call) => LOOK.test(call.name))) looks++
  }
  const last = messages.at(-1)
  const over = built
    ? calls >= MAX_BUILD_TOOL_CALLS || looks >= MAX_BUILD_LOOK_TURNS
    : calls >= MAX_TOOL_CALLS || looks >= MAX_LOOK_TURNS
  if (!over || last?.role !== 'tool') return messages
  const results = last.results.map((result, i, all) =>
    i === all.length - 1 ? { ...result, output: `${result.output}\n\n${RUN_BUDGET_NOTE}` } : result,
  )
  return [...messages.slice(0, -1), { ...last, results }]
}
