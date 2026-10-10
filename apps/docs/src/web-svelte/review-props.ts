// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: framework-free props for the Svelte Review ribbon.
import type { Editor } from '@tiptap/core'
import type { Lang } from '@gladoffice/i18n'
import type { RevisionDisplayMode } from '@gladoffice/docs-core/editor/revision-view'

export const AI_REWRITE_ACK_KEY = 'docs-ai-rewrite-ack'

export interface ReviewProps {
  editor: Editor
  lang: Lang
  hasDoc: boolean
  dropdown: string | null
  setDropdown: (updater: (previous: string | null) => string | null) => void
  aiAvailable?: boolean
  readOnly?: boolean
  /** A trusted dock preset ID (docs-core/ai/agent-presets). */
  onAiPreset: (presetId: string) => void
  commentCount: number
  /** unresolved root comments; 0 disables the AI resolve-comments action */
  openCommentCount: number
  resolvedCommentCount: number
  onShowComments: () => void
  /** create a comment on the current selection (disabled when selection is empty) */
  canComment: boolean
  onNewComment: () => void
  /** the caret sits in a comment anchor: Delete ▾ › Delete acts on that thread */
  commentAtCaret: boolean
  onDeleteComment: () => void
  onDeleteAllComments: (resolvedOnly: boolean) => void
  onGotoComment: (dir: 1 | -1) => void
  trackChanges: boolean
  onTrackChanges: (on: boolean) => void
  /** native check-as-you-type spellcheck (red squiggle) */
  spellcheck: boolean
  onSpellcheck: (on: boolean) => void
  revisionDisplay: RevisionDisplayMode
  onRevisionDisplay: (mode: RevisionDisplayMode) => void
  revisionCount: number
  onAcceptRevision: (all: boolean) => void
  onRejectRevision: (all: boolean) => void
  onGotoRevision: (dir: 1 | -1) => void
  /** an editing restriction or write lock makes the body read-only */
  isProtected: boolean
  /** comments restriction: adding comments stays allowed although the body is read-only */
  commentsAllowed: boolean
  /** trackedChanges restriction: the recorder is forced on (toggle and accept/reject disabled) */
  trackChangesForced: boolean
  /** any protection is configured (highlights the Protect Document button) */
  protectActive: boolean
  onProtectDoc: () => void
  onCompare: () => void
}
