// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import type { EditorState } from '@tiptap/pm/state'
import {
  getActiveSubEditor,
  subscribeSubEditorState,
} from '@gladoffice/docs-core/editor/active-editor'
import { onMount } from 'svelte'

export interface RibbonTarget {
  owner: Editor
  editor: Editor
  state: EditorState
}
/** Reactive editor reads and synchronous guards for page ribbon controls. */
export function createPageRibbonState(owner: () => Editor, hasDoc: () => boolean) {
  let revision = $state(0)
  const refresh = () => {
    revision++
  }
  const target = $derived.by(() => {
    void revision
    return getActiveSubEditor() ?? owner()
  })
  const editable = $derived.by(() => {
    void revision
    return hasDoc() && !owner().isDestroyed && owner().isEditable
  })
  $effect(() => {
    const editors = new Set([owner(), target])
    for (const editor of editors) {
      editor.on('transaction', refresh)
      editor.on('update', refresh)
      editor.on('destroy', refresh)
    }
    return () => {
      for (const editor of editors) {
        editor.off('transaction', refresh)
        editor.off('update', refresh)
        editor.off('destroy', refresh)
      }
    }
  })
  onMount(() => subscribeSubEditorState(refresh))
  function capture(main = false): RibbonTarget {
    const editor = main ? owner() : (getActiveSubEditor() ?? owner())
    return { owner: owner(), editor, state: editor.state }
  }
  function valid(snapshot: RibbonTarget, selection = false) {
    return (
      hasDoc() &&
      owner() === snapshot.owner &&
      !owner().isDestroyed &&
      owner().isEditable &&
      !snapshot.editor.isDestroyed &&
      snapshot.editor.isEditable &&
      snapshot.editor.state.doc === snapshot.state.doc &&
      (!selection || snapshot.editor.state.selection.eq(snapshot.state.selection))
    )
  }
  return {
    capture,
    valid,
    get revision() {
      return revision
    },
    get editor() {
      return target
    },
    get editable() {
      return editable
    },
  }
}
