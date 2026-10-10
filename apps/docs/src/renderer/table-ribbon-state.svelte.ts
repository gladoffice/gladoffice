// SPDX-License-Identifier: Apache-2.0
import { onDestroy, onMount } from 'svelte'
import type { Editor } from '@tiptap/core'
import { subscribeSubEditorState } from '@gladoffice/docs-core/editor/active-editor'
import {
  createTableRibbonActions,
  tableRibbonState,
  type TableRibbonTarget,
} from './table-ribbon-actions'

export function createTableRibbonState(
  editor: () => Editor,
  canEdit: () => boolean,
  documentKey: () => unknown,
  dropdown: () => string | null,
  setDropdown: (update: (previous: string | null) => string | null) => void,
) {
  const actions = createTableRibbonActions(editor, canEdit, documentKey)
  let revision = $state(0)
  const refresh = () => {
    revision++
  }
  const info = $derived.by(() => {
    void revision
    return tableRibbonState(editor())
  })
  const editable = $derived.by(() => {
    void revision
    return !!info && canEdit() && editor().isEditable
  })
  let menu = $state.raw<{ name: string; target: TableRibbonTarget | null } | null>(null)
  $effect(() => {
    const current = editor()
    current.on('transaction', refresh)
    current.on('update', refresh)
    current.on('destroy', refresh)
    return () => {
      current.off('transaction', refresh)
      current.off('update', refresh)
      current.off('destroy', refresh)
    }
  })
  onMount(() => subscribeSubEditorState(refresh))
  onDestroy(actions.dispose)
  $effect(() => {
    const name = dropdown()
    if (!name) menu = null
    else if (menu?.name !== name) menu = { name, target: actions.capture() }
  })
  function close() {
    setDropdown(() => null)
  }
  function toggle(name: string, write = true) {
    if (dropdown() === name) close()
    else {
      const target = actions.capture()
      if (!actions.valid(target, write)) return
      menu = { name, target }
      setDropdown(() => name)
    }
  }
  const menuEnabled = $derived.by(() => {
    void revision
    return actions.valid(menu?.target ?? null)
  })
  const menuNavigable = $derived.by(() => {
    void revision
    return actions.valid(menu?.target ?? null, false)
  })
  return {
    actions,
    close,
    toggle,
    get info() {
      return info
    },
    get editable() {
      return editable
    },
    get menuEnabled() {
      return menuEnabled
    },
    get menuNavigable() {
      return menuNavigable
    },
    get target() {
      return menu?.target ?? null
    },
    get revision() {
      return revision
    },
  }
}
