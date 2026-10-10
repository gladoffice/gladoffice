// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: isolate ribbon table commands and preserve exact targets through Svelte interactions.
import type { Editor } from '@tiptap/core'
import type { Command, EditorState } from '@tiptap/pm/state'
import { closeHistory } from '@tiptap/pm/history'
import { isInTable, mergeCells, selectedRect } from '@tiptap/pm/tables'
import { getActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { enterSelectedTable, tableCellsSelection } from '@gladoffice/docs-core/editor/table-ops'
import { repeatHeaderState } from '@gladoffice/docs-core/editor/table-properties'
import { setSelectedColumnWidth } from '@gladoffice/docs-core/editor/table-sizing'
import { pxToTwips, twipsToPx } from './units'

export interface TableRibbonTarget {
  editor: Editor
  state: EditorState
  documentKey: unknown
}
export function tableRibbonState(editor: Editor) {
  if (editor.isDestroyed || getActiveSubEditor()) return null
  const cells = tableCellsSelection(editor.state)
  const state = cells ? editor.state.apply(editor.state.tr.setSelection(cells)) : editor.state
  if (!isInTable(state)) return null
  try {
    const rect = selectedRect(state)
    const row = rect.table.child(rect.top)
    const cell = state.doc.nodeAt(
      rect.tableStart + rect.map.map[rect.top * rect.map.width + rect.left],
    )!
    return {
      attrs: rect.table.attrs,
      cell: cell.attrs,
      height: (row.attrs.heightTwips as number) || null,
      width: cell.attrs.colwidth?.[0] ? pxToTwips(Number(cell.attrs.colwidth[0])) : null,
      align: (cell.firstChild?.attrs.align as string | null) ?? 'left',
      canMerge: mergeCells(state),
      canSplit: rect.top > 0,
      header: repeatHeaderState(state),
    }
  } catch {
    return null
  }
}
/** No delayed table interaction may silently follow a new document or cell selection. */
export function createTableRibbonActions(
  editor: () => Editor,
  canEdit: () => boolean,
  documentKey: () => unknown,
) {
  let disposed = false
  function capture(): TableRibbonTarget | null {
    const current = editor()
    return !disposed && tableRibbonState(current)
      ? { editor: current, state: current.state, documentKey: documentKey() }
      : null
  }
  function valid(target: TableRibbonTarget | null, write = true) {
    return (
      !!target &&
      !disposed &&
      editor() === target.editor &&
      documentKey() === target.documentKey &&
      !target.editor.isDestroyed &&
      !getActiveSubEditor() &&
      (!write || (canEdit() && target.editor.isEditable)) &&
      target.editor.state.doc === target.state.doc &&
      target.editor.state.selection.eq(target.state.selection) &&
      !!tableRibbonState(target.editor)
    )
  }
  function prepare(target: TableRibbonTarget | null, write = true) {
    return (
      valid(target, write) && enterSelectedTable(target!.editor.state, target!.editor.view.dispatch)
    )
  }
  function run(command: Command, target = capture(), write = true, focus = true): boolean {
    if (!prepare(target, write)) return false
    const current = target!.editor
    if (write) current.view.dispatch(closeHistory(current.state.tr))
    const applied = command(current.state, current.view.dispatch, current.view)
    if (write) current.view.dispatch(closeHistory(current.state.tr))
    if (applied && focus) current.view.focus()
    return applied
  }
  return {
    capture,
    valid,
    prepare,
    run,
    dispose: () => {
      disposed = true
    },
  }
}

export function setTableRowHeight(height: number | null, maximum: number): Command {
  return (state, dispatch) => {
    if (!isInTable(state) || (height !== null && !Number.isFinite(height))) return false
    const rect = selectedRect(state)
    const twips = height && height > 0 ? Math.round(Math.min(height, maximum)) : null
    const tr = state.tr
    rect.table.forEach((row, offset, index) => {
      if (index >= rect.top && index < rect.bottom)
        tr.setNodeMarkup(rect.tableStart + offset, undefined, { ...row.attrs, heightTwips: twips })
    })
    dispatch?.(tr)
    return true
  }
}
export function setTableColumnWidth(twips: number | null, sectionContentWidthPx: number): Command {
  return (state, dispatch) => {
    if (!twips || !Number.isFinite(twips) || twips <= 0) return false
    return setSelectedColumnWidth(Math.max(1, Math.round(twipsToPx(twips))), sectionContentWidthPx)(
      state,
      dispatch,
    )
  }
}
