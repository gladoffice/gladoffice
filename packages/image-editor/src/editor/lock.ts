// SPDX-License-Identifier: Apache-2.0
// The canvas's side of the layer lock (docs/spec/image-editor.md, Layer model › Lock): a press
// of a tool that changes the active layer's pixels or position asks the document first, which
// refuses on a locked layer and says so. Selection, crop, text, pen, the shapes (each makes a
// new layer), the eyedropper, hand and zoom work on a locked layer. On a shape or text layer
// the same press asks to rasterize it first (Layer model › Shape layers; Tools › Text stays
// editable).
import type { ToolId } from '../tools/registry'
import type { EditorState } from './state.svelte'

const CHANGES_LAYER: ReadonlySet<ToolId> = new Set<ToolId>([
  'move',
  'spotHeal',
  'heal',
  'patch',
  'contentAwareFill',
  'brush',
  'pencil',
  'stamp',
  'eraser',
  'gradient',
  'bucket',
  'blur',
  'sharpen',
  'smudge',
  'dodge',
  'burn',
])

/** the tools whose Alt-press only samples (a colour, a clone source): it never changes the layer */
const SAMPLES_WITH_ALT: ReadonlySet<ToolId> = new Set<ToolId>(['brush', 'pencil', 'eraser', 'stamp', 'heal'])

/**
 * true when the press of the active tool must not start: its layer is locked (with the
 * notice), or it is a shape or text layer the press would paint on (Move without a selection
 * moves its shape or text), which asks to rasterize it first
 */
export function refusesLocked(ed: EditorState, alt = false): boolean {
  const { doc, tool } = ed
  if (ed.mode || !CHANGES_LAYER.has(tool) || (alt && SAMPLES_WITH_ALT.has(tool))) return false
  if (doc.lockedLayer()) return true
  if (!(doc.layer.shape || doc.layer.text) || (tool === 'move' && !doc.selection)) return false
  void import('../shape/rasterize').then((m) => m.askRasterize(ed))
  return true
}
