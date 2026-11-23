// SPDX-License-Identifier: Apache-2.0
// The picture editor's text box (docs/spec/image-editor.md, Code layout).
import { recomposite } from './canvas'
import type { EditorState } from './state.svelte'

const textCommit = () => import('../text/commit')
function startText(ed: EditorState, px: number, py: number) {
  ed.text = { x: px, y: py, value: '' }
  // the commit's module is ready by the time the text is committed
  void textCommit()
  requestAnimationFrame(() => ed.textArea?.focus())
}
/** a click with the Text tool: the text layer under it opens again, else a new box */
export async function textClick(ed: EditorState, px: number, py: number) {
  const texts = ed.doc.layers.filter((l) => l.text && l.visible && !l.kind)
  if (!texts.length) return startText(ed, px, py)
  const { textAt, textBoxOf } = await textCommit()
  const reach = 4 / ed.view.zoom
  // the topmost text layer whose lettering is under the click
  const hit = [...texts].reverse().find((l) => {
    const [x0, y0, x1, y1] = textBoxOf(l)
    return px >= x0 - reach && px <= x1 + reach && py >= y0 - reach && py <= y1 + reach
  })
  if (!hit) return startText(ed, px, py)
  const at = textAt(hit)
  ed.font = at.font
  ed.fontSize = at.size
  ed.bold = at.bold
  ed.colors.foreground = at.color
  ed.textBox.extra = at.box.extra
  ed.textBox.css = at.box.css
  // the old lettering hides while its box is open
  hit.visible = false
  recomposite(ed)
  ed.textLayer = hit
  ed.text = { x: at.x, y: at.y, value: at.value }
  requestAnimationFrame(() => ed.textArea?.focus())
}
/** closes the text box without a change; a text layer being edited shows again */
export function dropText(ed: EditorState) {
  if (ed.textLayer) {
    ed.textLayer.visible = true
    recomposite(ed)
  }
  ed.textLayer = null
  ed.text = null
}
export async function commitText(ed: EditorState) {
  const current = ed.text
  const layer = ed.textLayer
  dropText(ed)
  if (!current || !current.value.trim()) return
  const spec = { x: current.x, y: current.y, value: current.value, font: ed.font, size: ed.fontSize, bold: ed.bold, color: ed.colors.foreground, box: $state.snapshot(ed.textBox) }
  const commit = await textCommit()
  if (layer) await commit.editText(ed.ctx, layer, spec)
  else await commit.commitText(ed.ctx, spec)
}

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
