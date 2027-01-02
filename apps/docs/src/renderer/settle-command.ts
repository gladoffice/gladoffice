// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Transaction } from '@tiptap/pm/state'
import { applyRevisions, collectRevisions } from '@gladoffice/docs-core/editor/revisions'
import {
  acceptCurrentRevision,
  rejectCurrentRevision,
} from '@gladoffice/docs-core/editor/settle-current'
import { holdsElsewhere } from '@gladoffice/docs-core/editor/changes-elsewhere'
import { placesLeft } from '@gladoffice/docs-core/editor/unsettled-changes'
import { t } from '@gladoffice/docs-core/i18n/locale'
import { currentDocGeneration } from './file-actions'
import type { ReviewContext } from './review-actions'

/**
 * Accept and Reject of the Review tab, which brings this code and hands it to the controller:
 * Docs' first open holds none of it (docs/spec/editors/document.md, First open).
 */
export function handleRevision(
  ctx: ReviewContext,
  action: 'accept' | 'reject',
  all: boolean,
): void {
  if (!ctx.editor) return
  if (all) {
    const { editor } = ctx
    const generation = currentDocGeneration(editor)
    const settle = (tr?: Transaction) => {
      if (editor.isDestroyed || currentDocGeneration(editor) !== generation) return
      applyRevisions(editor, collectRevisions((tr ?? editor.state).doc), action, true, tr)
      const all = action === 'accept' ? 'appAllRevisionsAccepted' : 'appAllRevisionsRejected'
      const left = ctx.doc && placesLeft(editor.state.doc, ctx.doc.parsed).length
      ctx.setStatus(t(left ? 'appRevisionsLeft' : all))
      ctx.dirtyRef.current = true
    }
    if (ctx.settledElsewhere && ctx.doc && holdsElsewhere(ctx.doc.parsed))
      ctx
        .settledElsewhere(action)
        .then(settle, (error: Error) => ctx.setStatus(t('appOpenFailed', { error: error.message })))
    else settle()
  } else {
    const ok =
      action === 'accept' ? acceptCurrentRevision(ctx.editor) : rejectCurrentRevision(ctx.editor)
    if (!ok) ctx.setStatus(t('appNoRevisionsToHandle'))
    ctx.dirtyRef.current = true
  }
}
