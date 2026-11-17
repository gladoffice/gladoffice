// SPDX-License-Identifier: Apache-2.0
import { untrack } from 'svelte'
import type { Editor } from '@tiptap/core'
import type { Lang } from '@gladoffice/i18n'
import { getActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { createEditorSession } from './format-dialog-session.svelte'
export interface InsertDialogProps {
  editor: Editor
  lang: Lang
  onClose: () => void
  canEdit?: boolean
  documentKey?: unknown
  returnFocus?: HTMLElement | null
}
/** Capture the insertion target without letting delayed dialogs retarget another document. */
export function createInsertSession(
  main: () => Editor,
  canEdit: () => boolean,
  key: () => unknown,
  mainOnly = false,
) {
  const owner = untrack(main)
  const target = mainOnly ? owner : (getActiveSubEditor() ?? owner)
  const documentKey = untrack(key)
  let baseline = target.state
  let ownerDoc = owner.state.doc
  const session = createEditorSession({
    main,
    canEdit,
    owner,
    target,
    followsActive: !mainOnly,
    unchanged: () =>
      key() === documentKey &&
      owner.state.doc === ownerDoc &&
      target.state.doc === baseline.doc &&
      target.state.selection.eq(baseline.selection),
  })
  return {
    target,
    valid: session.valid,
    acceptOwnChange() {
      baseline = target.state
      ownerDoc = owner.state.doc
      session.refresh()
    },
    get writable() {
      return session.writable
    },
  }
}
