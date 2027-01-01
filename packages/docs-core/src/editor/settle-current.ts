// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import { currentRevision } from './revisions'
import { applyRevisions } from './settle-revisions'

// not in revisions.ts, which Docs' first open holds: settle-revisions.ts would come with it

export function acceptCurrentRevision(editor: Editor): boolean {
  const r = currentRevision(editor)
  if (!r) return false
  applyRevisions(editor, [r], 'accept')
  return true
}

export function rejectCurrentRevision(editor: Editor): boolean {
  const r = currentRevision(editor)
  if (!r) return false
  applyRevisions(editor, [r], 'reject')
  return true
}
