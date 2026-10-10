// SPDX-License-Identifier: Apache-2.0
/** Supplemental English source for the preserved editor-owned batch edit queue. */
export const agentPanelQueueEnglish = {
  title: 'Queued edits',
  count: '{count} / {max}',
  locate: 'Locate passage',
  edit: 'Edit instruction',
  instruction: 'Instruction',
  discard: 'Discard queued edit',
  clear: 'Clear queue',
  confirmClear: 'Discard all queued edits? Count: {count}',
  send: 'Send queued edits',
  orphan: 'The original passage is no longer available.',
  unavailable: 'The queued edits could not be prepared. Review the queue and try again.',
  fold: 'Show or hide queued edits',
} as const

export type AgentPanelQueueKey = keyof typeof agentPanelQueueEnglish
export type AgentPanelQueueStrings = { [K in AgentPanelQueueKey]: string }
