// SPDX-License-Identifier: Apache-2.0
import { onMount, untrack } from 'svelte'
import type { Editor } from '@tiptap/core'
import type { Block, DocDefaults, DocGrid, StyleInfo } from '@gladoffice/docx-engine'
import {
  getActiveSubEditor,
  subscribeSubEditorState,
} from '@gladoffice/docs-core/editor/active-editor'

export interface FormatDialogProps {
  editor: Editor
  onClose: () => void
  canEdit?: boolean
  returnFocus?: HTMLElement | null
}
export interface ParagraphDialogProps extends FormatDialogProps {
  styles?: Map<string, StyleInfo>
  blocks?: Block[]
  docDefaults?: DocDefaults
  pageWidth?: number
  docGrid?: DocGrid
}

/**
 * The part every Docs dialog session shares: the dialog writes only while the editor that
 * opened it (`owner`) is still the main one, both it and `target` are alive and editable,
 * `target` is still the active editor (unless `followsActive` is false), and `unchanged()`
 * holds. `writable` follows every transaction, update, destroy and sub-editor change.
 */
export function createEditorSession(options: {
  main: () => Editor
  canEdit: () => boolean
  owner: Editor
  target: Editor
  followsActive: boolean
  unchanged: () => boolean
}) {
  const { main, canEdit, owner, target, followsActive, unchanged } = options
  let revision = $state(0)
  let disposed = false
  function valid() {
    return (
      !disposed &&
      canEdit() &&
      main() === owner &&
      !owner.isDestroyed &&
      owner.isEditable &&
      !target.isDestroyed &&
      target.isEditable &&
      (!followsActive || (getActiveSubEditor() ?? owner) === target) &&
      unchanged()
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
    valid,
    /** re-reads `writable` after a change `unchanged()` now accepts */
    refresh() {
      revision++
    },
    get writable() {
      return writable
    },
  }
}

/** A modal owns the editor and selection that opened it. It never silently
 * applies a saved draft to another paragraph, document or textbox. */
export function createFormatDialogSession(main: () => Editor, canEdit: () => boolean) {
  const owner = untrack(main)
  const target = getActiveSubEditor() ?? owner
  const initial = target.state
  const session = createEditorSession({
    main,
    canEdit,
    owner,
    target,
    followsActive: true,
    unchanged: () =>
      target.state.doc === initial.doc &&
      target.state.selection.eq(initial.selection) &&
      target.state.storedMarks === initial.storedMarks,
  })
  return {
    target,
    initial,
    valid: session.valid,
    get writable() {
      return session.writable
    },
  }
}
