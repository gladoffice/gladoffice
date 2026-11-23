// SPDX-License-Identifier: Apache-2.0
// The open text box and the options bar (docs/spec/image-editor.md, Tools › Text: the box
// stays open while its options change); fetched when a text box first opens (Budgets).
import type { EditorState } from './state.svelte'
import { commitText } from './text.svelte'

/** whether `el` is the text box or a control of the options bar (or a popup it opened) */
function keepsText(ed: EditorState, el: EventTarget | null): boolean {
  return el instanceof Element && (el === ed.textArea || Boolean(el.closest('[data-pe-options], [data-pe-font-picker]')))
}
/**
 * The text box's blur (docs/spec/image-editor.md, Tools › Text: the box stays open while its
 * options change): the focus going to a control of the options bar keeps the box open with
 * its selection; going anywhere else commits the text.
 */
export function textBlur(ed: EditorState, e: FocusEvent) {
  if (!keepsText(ed, e.relatedTarget)) void commitText(ed)
}
/** the options bar's focusout while a text box is open: leaving both commits the text */
export function optionsFocusOut(ed: EditorState, e: FocusEvent) {
  if (ed.text && !keepsText(ed, e.relatedTarget)) void commitText(ed)
}
/** a change in the options bar while a text box is open: the box takes the focus back, its selection kept */
export function optionsChanged(ed: EditorState) {
  const area = ed.textArea
  if (!ed.text || !area) return
  const { selectionStart, selectionEnd, selectionDirection } = area
  requestAnimationFrame(() => {
    if (!ed.text) return
    area.focus({ preventScroll: true })
    area.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? undefined)
  })
}
