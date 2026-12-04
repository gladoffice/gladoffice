// SPDX-License-Identifier: Apache-2.0
// Each AI edit is its own version (docs/spec/git-folder.md, AI edits): a run of the AI panel
// that changed the document, seen in the session's snapshots when it ends.
import type { AgentSessionSnapshot } from '@gladoffice/ai-web/agent-session'

type Runs = Pick<AgentSessionSnapshot, 'status' | 'runs' | 'displayMessages'>

const lastRun = (snapshot: Runs) => {
  const record = snapshot.runs.at(-1)
  return record && { id: record.parts?.at(-1) ?? record.runId, size: record.changes.length }
}

/**
 * The user's instruction of the run that just ended, when it changed the document: the
 * runs gained a record, or the last record grew (a Continue); undefined otherwise.
 */
export function finishedAiEdit(before: Runs, after: Runs): string | undefined {
  if (after.status !== 'idle' || before.status === 'idle') return undefined
  const [was, now] = [lastRun(before), lastRun(after)]
  const same = after.runs.length === before.runs.length && was?.id === now?.id
  if (!now || (same && was?.size === now.size)) return undefined
  const asked = after.displayMessages?.find(
    (entry) => entry.role === 'user' && entry.runId === now.id,
  )
  return asked?.text ?? ''
}

/** An outside agent's calls on one document count as one edit once they rest this long. */
export const OUTSIDE_EDIT_REST_MS = 1500
/** …or at the latest this long after the first of them, however busy the agent is. */
export const OUTSIDE_EDIT_MAX_MS = 10_000
/** The distinct tools a message names at most. */
const OUTSIDE_TOOLS = 8

/**
 * An outside agent's edits (the bridge, MCP; docs/spec/git-folder.md, AI edits): its
 * mutating calls on a document are gathered until they rest (or the longest wait passes, or
 * `end` says the agent's run ended), then `edited` gets the distinct tools it called, so each
 * burst of calls is one version right after it.
 */
export function outsideEdits<K>(
  edited: (key: K, tools: string[]) => void,
  rest = OUTSIDE_EDIT_REST_MS,
  longest = OUTSIDE_EDIT_MAX_MS,
  now: () => number = Date.now,
): {
  note(key: K, tool: string): void
  end(key: K): void
  cancel(key: K, seen?: number): void
  seen(): number
} {
  const pending = new Map<
    K,
    { tools: Set<string>; first: number; last: number; timer: ReturnType<typeof setTimeout> }
  >()
  // every call noted, counted: a save covers those noted before it captured the document
  let count = 0
  const take = (key: K) => {
    const entry = pending.get(key)
    if (entry) clearTimeout(entry.timer)
    pending.delete(key)
    return entry
  }
  const end = (key: K) => {
    const entry = take(key)
    if (entry) edited(key, [...entry.tools])
  }
  return {
    /**
     * a save covered the pending edits: they make no version of their own; with `seen` (what
     * `seen()` said when the save captured the document), not when one came after it
     */
    cancel(key, seen) {
      const entry = pending.get(key)
      if (entry && (seen === undefined || entry.last <= seen)) take(key)
    },
    /** the calls noted so far, to pass to `cancel` once a save that captured now completes */
    seen: () => count,
    note(key, tool) {
      const entry = pending.get(key)
      if (entry) clearTimeout(entry.timer)
      const tools = entry?.tools ?? new Set<string>()
      if (tools.size < OUTSIDE_TOOLS) tools.add(tool)
      const first = entry?.first ?? now()
      const wait = Math.max(0, Math.min(rest, first + longest - now()))
      pending.set(key, { tools, first, last: ++count, timer: setTimeout(() => end(key), wait) })
    },
    end,
  }
}

/**
 * Watch a session: `edited` gets each AI edit's instruction when its run ends. Returns the
 * unsubscribe.
 */
export function watchAiEdits(
  session: { subscribe(listener: (snapshot: AgentSessionSnapshot) => void): () => void },
  edited: (instruction: string) => void,
): () => void {
  let before: Runs | undefined
  return session.subscribe((snapshot) => {
    const instruction = before && finishedAiEdit(before, snapshot)
    const { status, runs, displayMessages } = snapshot
    before = { status, runs, displayMessages }
    if (instruction !== undefined) edited(instruction)
  })
}
