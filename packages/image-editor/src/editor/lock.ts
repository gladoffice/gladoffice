// SPDX-License-Identifier: Apache-2.0
// The canvas's side of the layer lock (docs/spec/image-editor.md, Layer model › Lock): a press
// of a tool that changes the active layer's pixels or position asks the document first, which
// refuses on a locked layer and says so. Selection, crop, text, pen, the eyedropper, hand and
// zoom work on a locked layer.
import type { ToolId } from '../tools/registry'
import type { EditorState } from './state.svelte'

const CHANGES_LAYER: ReadonlySet<ToolId> = new Set<ToolId>([
  'move',
  'spotHeal',
  'heal',
  'patch',
  'contentAwareFill',
  'brush',
  'stamp',
  'eraser',
  'gradient',
  'bucket',
  'blur',
  'sharpen',
  'smudge',
  'dodge',
  'burn',
  'shapeRect',
  'shapeRounded',
  'shapeEllipse',
  'shapePolygon',
  'shapeStar',
  'shapeLine',
  'shapeArrow',
])

/** the tools whose Alt-press only samples (a colour, a clone source): it never changes the layer */
const SAMPLES_WITH_ALT: ReadonlySet<ToolId> = new Set<ToolId>(['brush', 'eraser', 'stamp', 'heal'])

/** true (and the notice) when the press of the active tool must not start: its layer is locked */
export function refusesLocked(ed: EditorState, alt = false): boolean {
  if (ed.mode || !CHANGES_LAYER.has(ed.tool) || (alt && SAMPLES_WITH_ALT.has(ed.tool))) return false
  return ed.doc.lockedLayer()
}
