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
/** a click with the Text tool: the text layer under it opens again, else a new box */
export async function textClick(ed: EditorState, px: number, py: number) {
  const texts = ed.doc.layers.filter((l) => l.text && l.visible && !l.kind)
  if (!texts.length) return startText(ed, px, py)
  const { textAt, textBoxOf, runsOf, baseStyle } = await textCommit()
  const reach = 4 / ed.view.zoom
  // the topmost text layer whose lettering is under the click
  const hit = [...texts].reverse().find((l) => {
    const [x0, y0, x1, y1] = textBoxOf(l)
    return px >= x0 - reach && px <= x1 + reach && py >= y0 - reach && py <= y1 + reach
  })
  if (!hit) return startText(ed, px, py)
  const at = textAt(hit)
  const runs = runsOf(at)
  // the defaults and the foreground colour take its first character's style
  const first = runs[0]?.style ?? baseStyle(at)
  ed.font = first.font
  ed.fontSize = first.size
  ed.bold = first.bold
  ed.italic = first.italic
  ed.underline = first.underline
  ed.colors.foreground = first.color
  ed.textBox.extra = at.box.extra
  ed.textBox.css = at.box.css
  // the old lettering hides while its box is open
  hit.visible = false
  recomposite(ed)
  ed.textLayer = hit
  ed.text = { x: at.x, y: at.y, value: at.value, runs, base: baseStyle(at) }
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
  const { x, y, runs, base } = $state.snapshot(current)
  const box = $state.snapshot(ed.textBox)
  const commit = await textCommit()
  const spec = { x, y, ...commit.fromRuns(runs, base), box }
  if (layer) await commit.editText(ed.ctx, layer, spec)
  else await commit.commitText(ed.ctx, spec)
}

