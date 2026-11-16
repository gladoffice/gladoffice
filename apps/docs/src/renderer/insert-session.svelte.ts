// SPDX-License-Identifier: Apache-2.0
import { onMount, untrack } from 'svelte'
import type { Editor } from '@tiptap/core'
import type { Lang } from '@gladoffice/i18n'
import {
  getActiveSubEditor,
  subscribeSubEditorState,
} from '@gladoffice/docs-core/editor/active-editor'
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
  let revision = $state(0)
  let disposed = false
  function valid() {
    return (
      !disposed &&
      canEdit() &&
      main() === owner &&
      key() === documentKey &&
      !owner.isDestroyed &&
      owner.isEditable &&
      !target.isDestroyed &&
      target.isEditable &&
      (mainOnly || (getActiveSubEditor() ?? owner) === target) &&
      owner.state.doc === ownerDoc &&
      target.state.doc === baseline.doc &&
      target.state.selection.eq(baseline.selection)
    )
  }
  const writable = $derived.by(() => {
    void revision
    return valid()
  })
  onMount(() => {
    const refresh = () => {
      revision++
    }
    const editors = new Set([owner, target])
    for (const editor of editors) {
      editor.on('transaction', refresh)
      editor.on('update', refresh)
      editor.on('destroy', refresh)
    }
    const unsubscribe = subscribeSubEditorState(refresh)
    return () => {
      disposed = true
      unsubscribe()
      for (const editor of editors) {
        editor.off('transaction', refresh)
        editor.off('update', refresh)
        editor.off('destroy', refresh)
      }
    }
  })
  return {
    target,
    valid,
    acceptOwnChange() {
      baseline = target.state
      ownerDoc = owner.state.doc
      revision++
    },
    get writable() {
      return writable
    },
  }
}
