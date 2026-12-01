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
