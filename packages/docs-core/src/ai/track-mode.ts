// SPDX-License-Identifier: Apache-2.0
import type { AgentToolDef } from '../shared/ipc'

/** The document's Track Changes mode (Review › Track Changes, the status bar button). */
export interface AiTrackChangesAccess {
  current(): { on: boolean; forced: boolean }
  set(on: boolean): void
}

export const SET_TRACK_CHANGES_TOOL: AgentToolDef = {
  name: 'set_track_changes',
  description:
    "Turn the document's Track Changes mode on or off, like Review › Track Changes. While it is on, every later edit (the user's and yours) is recorded as a revision the user can accept or reject. Only when the user asks to start or stop tracking changes. A document protected for tracked changes cannot turn it off. The mode is not a document edit: Undo run does not switch it back.",
  inputSchema: {
    type: 'object',
    properties: { on: { type: 'boolean', description: 'true = track changes, false = stop' } },
    required: ['on'],
  },
}

export function setTrackChanges(
  input: Record<string, unknown>,
  access: AiTrackChangesAccess,
): { output: string } | { error: string } {
  if (typeof input.on !== 'boolean') return { error: 'on must be true or false' }
  const { on, forced } = access.current()
  if (!input.on && forced)
    return {
      error:
        'The document is protected for tracked changes, so Track Changes cannot be turned off; nothing was changed.',
    }
  if (on === input.on) return { output: `Track Changes was already ${on ? 'on' : 'off'}.` }
  access.set(input.on)
  return {
    output: input.on
      ? 'Track Changes is on: later edits are recorded as revisions (your own next edits too, unless the user switched AI tracking off in the panel).'
      : 'Track Changes is off: later edits change the text directly. Existing revisions stay until they are accepted or rejected.',
  }
}
