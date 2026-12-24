// SPDX-License-Identifier: Apache-2.0
import { isHandledShape } from '../model/handled-shape'
import type { NodeId, Vec2 } from '../model/types'
import type { AnchorSelection, Editor } from '../store/editor.svelte'
import {
  deleteSelectedAnchors,
  isEditableNode,
  nudgeSelectedAnchors,
  selectAllAnchors,
} from '../store/node-edit-actions'
import { letterKey } from '@gladoffice/ui/letter-key'
import { ConvertToPathCommand, NormalizePathCommand } from '../store/path-commands'

/**
 * The Node tool outside its pointer gestures (those live in `NodeEditing`):
 * activation, the hit-test attributes of the overlay and the keyboard.
 */

/**
 * Node types the Node tool edits: paths, lines and polygons (after an implicit conversion),
 * rectangles and ellipses by their own handles.
 */
export const EDITABLE_TYPES = new Set(['path', 'rect', 'ellipse', 'line', 'polygon'])

/** Arrow key steps, in document units. */
const NUDGE_STEP = 1
const NUDGE_STEP_LARGE = 10

/** `<nodeId>:<subpath>:<index>` and `<nodeId>:<subpath>:<index>:<side>`. */
export function parseAnchorAttribute(value: string | null | undefined): AnchorSelection | null {
  if (!value) return null
  const parts = value.split(':')
  if (parts.length < 3) return null
  const index = Number(parts.pop())
  const subpath = Number(parts.pop())
  const nodeId = parts.join(':')
  if (!nodeId || !Number.isInteger(subpath) || !Number.isInteger(index)) return null
  return { nodeId, subpath, index }
}

export function parseHandleAttribute(
  value: string | null | undefined,
): { anchor: AnchorSelection; side: 'in' | 'out' } | null {
  if (!value) return null
  const separator = value.lastIndexOf(':')
  const side = value.slice(separator + 1)
  if (side !== 'in' && side !== 'out') return null
  const anchor = parseAnchorAttribute(value.slice(0, separator))
  return anchor ? { anchor, side } : null
}

/** `<nodeId>:<subpath>:<segment>`, the same shape as an anchor attribute. */
export function parseSegmentAttribute(
  value: string | null | undefined,
): { nodeId: NodeId; subpath: number; segment: number } | null {
  const parsed = parseAnchorAttribute(value)
  return parsed ? { nodeId: parsed.nodeId, subpath: parsed.subpath, segment: parsed.index } : null
}

/**
 * Turns the selected shapes into editable paths: lines and polygons become paths and
 * every selected path is normalised, both as undoable commands, so every later edit is
 * structure-preserving (spec §5.3, §5.5). A rectangle or ellipse stays one: the Node tool
 * shows its own handles (docs/spec/svg-editor.md, Shape handles).
 */
export function activateNodeEditing(editor: Editor, ids: NodeId[]): void {
  const project = editor.document.project
  const editable = ids.filter(
    (id) => isEditableNode(project, id) && !isHandledShape(project.nodes[id]),
  )
  const conversion = ConvertToPathCommand(editor.document.project, editable)
  if (conversion) editor.document.execute(conversion)
  for (const id of editable) {
    const normalization = NormalizePathCommand(editor.document.project, id)
    if (normalization) editor.document.execute(normalization)
  }
}

/**
 * Keyboard editing while the Node tool is active: it owns `Delete` (anchors are
 * removed, never layers), the arrow keys and `Ctrl/Cmd+A`. Returns true when the
 * key was consumed, so the global shortcuts leave it alone.
 */
export function handleNodeEditKeyDown(editor: Editor, event: KeyboardEvent): boolean {
  if (editor.tool.active !== 'node') return false
  const modifier = event.ctrlKey || event.metaKey

  if (modifier && !event.shiftKey && !event.altKey && letterKey(event) === 'a') {
    event.preventDefault()
    selectAllAnchors(editor)
    return true
  }
  if (modifier || event.altKey) return false

  if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault()
    deleteSelectedAnchors(editor)
    return true
  }

  const step = event.shiftKey ? NUDGE_STEP_LARGE : NUDGE_STEP
  const direction: Record<string, Vec2> = {
    ArrowLeft: { x: -step, y: 0 },
    ArrowRight: { x: step, y: 0 },
    ArrowUp: { x: 0, y: -step },
    ArrowDown: { x: 0, y: step },
  }
  const delta = direction[event.key]
  if (delta && editor.nodeEdit.selected.length > 0) {
    event.preventDefault()
    nudgeSelectedAnchors(editor, delta)
    return true
  }
  return false
}
