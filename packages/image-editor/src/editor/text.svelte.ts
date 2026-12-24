// SPDX-License-Identifier: Apache-2.0
// The image editor's text box (docs/spec/image-editor.md, Code layout).
import { recomposite } from './canvas'
import type { Point } from '../transform'
import type { EditorState } from './state.svelte'

const open = () => import('../text/open')
/** a click with the Text tool: the text layer under it opens again, else a new box (src/text/open.ts) */
export async function textClick(ed: EditorState, px: number, py: number) {
  await (await open()).textClick(ed, px, py)
}
/** a drag with the Text tool: a new paragraph text in the frame from `from` to `to` (src/text/open.ts) */
export async function textFrame(ed: EditorState, from: Point, to: Point) {
  await (await open()).textFrame(ed, from, to)
}
/** closes the text box without a change; a text layer being edited shows again */
export function dropText(ed: EditorState, inCommand = false) {
  if (ed.textLayer) {
    const layer = ed.textLayer
    const reveal = () => {
      layer.visible = true
      recomposite(ed)
    }
    if (inCommand) reveal()
    else ed.interact(reveal)
  }
  ed.textLayer = null
  ed.text = null
  // a text opened by the Move tool's double-click: the Move tool comes back (Tools › Move)
  if (ed.backToMove) {
    ed.backToMove = false
    ed.tool = 'move'
  }
}
export function commitText(ed: EditorState, inCommand = false) {
  // a phone keyboard keeps a word composed until a space: the tap that ends the text comes first
  ed.textEdit?.takeComposed()
  const current = ed.text
  const layer = ed.textLayer
  dropText(ed, inCommand)
  if (!current || !current.value.trim()) return
  // Capture the closed box now. Its turn includes loading the font and drawing the layer.
  const box = $state.snapshot(ed.textBox)
  const text = $state.snapshot(current)
  const commit = () => open().then((m) => m.commitBox(ed, text, box, layer))
  return inCommand ? commit() : ed.enqueue(commit)
}
