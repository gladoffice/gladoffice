// SPDX-License-Identifier: Apache-2.0
// A click with the Text tool on a text layer (docs/spec/image-editor.md, Tools › Text stays
// editable): its box opens again with its runs. Loaded on the first such click (Budgets).
import { recomposite } from '../editor/canvas'
import type { EditorState } from '../editor/state.svelte'

/** opens the topmost visible text layer whose lettering is under the click again; false when there is none */
export async function reopenText(ed: EditorState, px: number, py: number): Promise<boolean> {
  const texts = ed.doc.layers.filter((l) => l.text && l.visible && !l.kind)
  const { textAt, textBoxOf, runsOf, baseStyle } = await import('./commit')
  const reach = 4 / ed.view.zoom
  // the topmost text layer whose lettering is under the click
  const hit = [...texts].reverse().find((l) => {
    const [x0, y0, x1, y1] = textBoxOf(l)
    return px >= x0 - reach && px <= x1 + reach && py >= y0 - reach && py <= y1 + reach
  })
  if (!hit) return false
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
  return true
}
