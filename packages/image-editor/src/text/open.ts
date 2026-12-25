// SPDX-License-Identifier: Apache-2.0
// The Text tool's box opening and committing (docs/spec/image-editor.md, Tools › Text and Text
// stays editable): a new box, a text layer's box opened again with its runs, and the commit.
// Loaded on the Text tool's first click (Budgets).
import { recomposite } from '../editor/canvas'
import type { EditorState } from '../editor/state.svelte'
import type { Layer } from '../pixels'
import type { ToolContext } from '../tools/context'
import type { PenHandler } from '../tools/pen'
import type { Point } from '../transform'
import { frameMin } from './layout'
import { pathAt } from './on-path'

/** a new, empty box in the defaults of the next text (the options bar, the foreground colour) */
function startText(
  ed: EditorState,
  px: number,
  py: number,
  frame?: { width: number; height: number },
) {
  const base = {
    font: ed.font,
    size: ed.fontSize,
    bold: ed.bold,
    italic: ed.italic,
    underline: ed.underline,
    color: ed.colors.foreground,
  }
  const work = (ed.handlers.get('pen') as PenHandler | undefined)?.state.path ?? null
  const path = frame ? null : pathAt(work, ed.doc.layers, px, py, 4 / ed.view.zoom)
  // on a path the box opens as a line above where the text starts
  ed.text = path
    ? { x: px, y: py - ed.fontSize * 1.25, value: '', runs: [], base, path }
    : { x: px, y: py, value: '', runs: [], base, ...(frame ? { frame } : {}) }
  // what the box's blur and the options bar ask while it is open
  void import('../editor/text-box')
  // the commit's module is ready by the time the text is committed
  void import('./commit')
  requestAnimationFrame(() => ed.textArea?.focus())
}

/** a drag with the Text tool: a new box in the frame it drew, at least a character of the size each way */
export function textFrame(ed: EditorState, from: Point, to: Point) {
  // vertical text's place is its right edge: its columns run from the right
  const vertical = ed.textBox.extra.vertical === true
  const least = frameMin(ed.fontSize, vertical)
  const width = Math.max(least.width, Math.abs(to[0] - from[0]))
  const height = Math.max(least.height, Math.abs(to[1] - from[1]))
  const x = vertical ? Math.max(from[0], to[0]) : Math.min(from[0], to[0])
  startText(ed, x, Math.min(from[1], to[1]), { width, height })
}

/** a click with the Text tool: the text layer under it opens again, else a new box */
export async function textClick(ed: EditorState, px: number, py: number) {
  if (!(await reopenText(ed, px, py))) startText(ed, px, py)
}

/** says that a Photoshop text was drawn without the settings only Photoshop has; after its turn, which a dialog would end with */
export function tellPsdLoss(ctx: ToolContext): void {
  void import('../formats/loss-text').then((m) => m.tellTextLoss(ctx))
}

/** the box's text (snapshots taken as it closed) into a new layer, or into the layer it was opened on */
export async function commitBox(
  ed: EditorState,
  current: NonNullable<EditorState['text']>,
  box: EditorState['textBox'],
  layer: Layer | null,
) {
  const commit = await import('./commit')
  const spec = {
    x: current.x,
    y: current.y,
    ...commit.fromRuns(current.runs, current.base),
    box,
    ...(current.path ? { path: current.path } : {}),
    ...(current.frame ? { frame: current.frame } : {}),
    ...(current.warp ? { warp: current.warp } : {}),
  }
  if (!layer) await commit.commitText(ed.ctx, spec)
  else if (await commit.editText(ed.ctx, layer, spec)) tellPsdLoss(ed.ctx)
}

/** opens the topmost visible text layer whose lettering is under the click again; false when there is none */
async function reopenText(ed: EditorState, px: number, py: number): Promise<boolean> {
  const texts = ed.doc.layers.filter((l) => l.text && l.visible && !l.kind)
  if (!texts.length) return false
  const { textAt, textBoxOf, transformOf, runsOf, baseStyle } = await import('./commit')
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
  // a transformed text's box opens transformed, where its lettering is
  const transform = transformOf(hit)
  ed.text = {
    x: at.x,
    y: at.y,
    value: at.value,
    runs,
    base: baseStyle(at),
    ...(transform ? { transform } : {}),
    ...(at.path ? { path: at.path } : {}),
    ...(at.frame ? { frame: at.frame } : {}),
    ...(at.warp ? { warp: at.warp } : {}),
  }
  requestAnimationFrame(() => ed.textArea?.focus())
  return true
}
