// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import type { FindPlace, Op } from '@gladoffice/docs-core/ai/ops'
import type { StringKey } from '@gladoffice/docs-core/i18n/locale'
import { compileFind, findInDoc, type FindOptions } from '@gladoffice/docs-core/editor/find'
import type { PageLayout, GoToTarget } from '@gladoffice/docs-core/editor/goto'
interface Range {
  from: number
  to: number
}

/** literal search over the editor (kept for callers that only need ranges) */
export function findMatches(
  editor: Editor,
  query: string,
  opts: Pick<FindOptions, 'matchCase' | 'wholeWord'>,
): Range[] {
  const compiled = compileFind(query, { ...opts, mode: 'literal', matchWidth: true })
  if (!compiled.ok) return []
  return findInDoc(editor.state.doc, compiled.query, { ...opts, matchWidth: true })
}

export type FindTab = 'find' | 'replace' | 'goto'

export interface FindPanelProps {
  editor: Editor
  onClose: () => void
  /** Ctrl+F / menu Find bump this to put focus back in the find field while the panel is already open */
  focusFindNonce?: number
  /** Ctrl+H bumps this to land focus on the replace field (falls back to find when read-only) */
  focusReplaceNonce?: number
  /** Go To shortcut / menu: switch to the Go To tab */
  focusGoToNonce?: number
  /** last pagination pass, for page / section / line targets */
  layout?: () => PageLayout | null
  /** the texts the search does not reach, to name those that hold the query */
  outsideBody?: () => FindPlace[]
  /** Replace All in those texts, in the Undo step of the body's if it `joins` one; how many */
  replaceElsewhere?: (op: Omit<Op, 'op'>, joins: boolean) => Promise<number>
}

export const PLACE_KEYS: Record<NonNullable<FindPlace['kind']>, StringKey> = {
  header: 'ribbonHeader',
  footer: 'ribbonFooter',
  footnote: 'appGoToFootnote',
  endnote: 'appGoToEndnote',
  comment: 'appGoToComment',
  textBox: 'ribbonTextBox',
  chart: 'ribbonChart',
  field: 'ribbonField',
}

export const ERROR_KEYS: Record<string, StringKey> = {
  'invalid-pattern': 'appFindErrInvalid',
  'trailing-backslash': 'appFindErrInvalid',
  'nothing-to-repeat': 'appFindErrInvalid',
  'bad-repeat': 'appFindErrInvalid',
  'unbalanced-paren': 'appFindErrParen',
  'unbalanced-bracket': 'appFindErrBracket',
  'empty-set': 'appFindErrBracket',
  'bad-caret-code': 'appFindErrCaret',
  'paragraph-mark-position': 'appFindErrParaMark',
}

export const TARGET_KEYS: Record<GoToTarget, StringKey> = {
  page: 'appGoToPage',
  section: 'appGoToSection',
  line: 'appGoToLine',
  bookmark: 'appGoToBookmark',
  comment: 'appGoToComment',
  footnote: 'appGoToFootnote',
  endnote: 'appGoToEndnote',
  table: 'appGoToTable',
  heading: 'appGoToHeading',
}

/** index of the last item at or before the caret, -1 when none */
export function lastAtOrBefore(positions: Array<number | null>, caret: number): number {
  let idx = -1
  positions.forEach((p, i) => {
    if (p !== null && p <= caret) idx = i
  })
  return idx
}

const pendingCaretFocus = new WeakMap<Editor, () => void>()

/** place the caret at `pos` (nearest valid text position) and bring it on screen */
export function jumpTo(editor: Editor, pos: number): void {
  const { state, view } = editor
  const clamped = Math.max(0, Math.min(pos, state.doc.content.size))
  const sel = TextSelection.near(state.doc.resolve(clamped), 1)
  pendingCaretFocus.get(editor)?.()
  view.dispatch(state.tr.setSelection(sel).scrollIntoView())
  if (!view.hasFocus()) {
    // A native return from the Go To field restores the browser's old caret.
    // Synchronize the current editor selection before ProseMirror reads it.
    const clear = () => {
      view.dom.removeEventListener('focus', restore, true)
      editor.off('destroy', clear)
      pendingCaretFocus.delete(editor)
    }
    const restore = () => {
      clear()
      queueMicrotask(() => {
        if (!editor.isDestroyed && view.hasFocus()) view.focus()
      })
    }
    view.dom.addEventListener('focus', restore, { capture: true, once: true })
    editor.on('destroy', clear)
    pendingCaretFocus.set(editor, clear)
  }
  const { node } = view.domAtPos(sel.from)
  const el = node instanceof HTMLElement ? node : node.parentElement
  el?.scrollIntoView({ block: 'center' })
}
