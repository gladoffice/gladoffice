// SPDX-License-Identifier: Apache-2.0
// The picture editor's text box (docs/spec/image-editor.md, Code layout).
import { recomposite } from './canvas'
import type { EditorState } from './state.svelte'

const textCommit = () => import('../text/commit')
function startText(ed: EditorState, px: number, py: number) {
  // an empty box in the defaults of the next text (the options bar, the foreground colour)
  const base = { font: ed.font, size: ed.fontSize, bold: ed.bold, italic: ed.italic, underline: ed.underline, color: ed.colors.foreground }
  ed.text = { x: px, y: py, value: '', runs: [], base }
  // what the box's blur and the options bar ask while it is open (./text-box.ts)
  void import('./text-box')
  // the commit's module is ready by the time the text is committed
  void textCommit()
  requestAnimationFrame(() => ed.textArea?.focus())
}
/** a click with the Text tool: the text layer under it opens again, else a new box (src/text/reopen.ts) */
export async function textClick(ed: EditorState, px: number, py: number) {
  if (!ed.doc.layers.some((l) => l.text && l.visible && !l.kind)) return startText(ed, px, py)
  if (!(await (await import('../text/reopen')).reopenText(ed, px, py))) startText(ed, px, py)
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
  const { x, y, runs, base } = $state.snapshot(current)
  const box = $state.snapshot(ed.textBox)
  const commit = await textCommit()
  const spec = { x, y, ...commit.fromRuns(runs, base), box }
  if (layer) await commit.editText(ed.ctx, layer, spec)
  else await commit.commitText(ed.ctx, spec)
}

