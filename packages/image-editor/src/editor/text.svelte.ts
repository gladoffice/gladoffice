// SPDX-License-Identifier: Apache-2.0
// The image editor's text box (docs/spec/image-editor.md, Code layout).
import { recomposite } from './canvas'
import type { EditorState } from './state.svelte'

const open = () => import('../text/open')
/** a click with the Text tool: the text layer under it opens again, else a new box (src/text/open.ts) */
export async function textClick(ed: EditorState, px: number, py: number) {
  await (await open()).textClick(ed, px, py)
}
/** closes the text box without a change; a text layer being edited shows again */
export function dropText(ed: EditorState) {
  if (ed.textLayer) {
    ed.textLayer.visible = true
    recomposite(ed)
  }
  ed.textLayer = null
  ed.text = null
  // a text opened by the Move tool's double-click: the Move tool comes back (Tools › Move)
  if (ed.backToMove) {
    ed.backToMove = false
    ed.tool = 'move'
  }
}
export async function commitText(ed: EditorState) {
  const current = ed.text
  const layer = ed.textLayer
  dropText(ed)
  if (!current || !current.value.trim()) return
  // the edit is under way until its step is in (`textCommits`): a job waiting for the layer
  // (Smart Upscale & Enhance) sees it and finds the layer changed after it
  ed.textCommits++
  try {
    await (await open()).commitBox(ed, $state.snapshot(current), $state.snapshot(ed.textBox), layer)
  } finally {
    ed.textCommits--
  }
}
