import type { NodeId, Vec2 } from '../model/types'
import { useDocumentStore } from '../store/document'
import { useNodeEditStore } from '../store/node-edit'
import type { AnchorSelection } from '../store/node-edit'
import { deleteSelectedAnchors, isEditableNode, nudgeSelectedAnchors, selectAllAnchors } from '../store/node-edit-actions'
import { ConvertToPathCommand, NormalizePathCommand } from '../store/path-commands'
import { useToolStore } from '../store/tool'

/**
 * The Node tool outside its pointer gestures (those live in `NodeEditing`):
 * activation, the hit-test attributes of the overlay and the keyboard.
 */

/** Node types the Node tool can edit, directly or after an implicit conversion. */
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
 * Turns the selected shapes into editable paths: convertible primitives become
 * paths and every selected path is normalised, both as undoable commands, so
 * every later edit is structure-preserving (spec §5.3, §5.5).
 */
export function activateNodeEditing(ids: NodeId[]): void {
  const editable = ids.filter((id) => isEditableNode(useDocumentStore.getState().project, id))
  const conversion = ConvertToPathCommand(editable)
  if (conversion) useDocumentStore.getState().execute(conversion)
  for (const id of editable) {
    const normalization = NormalizePathCommand(id)
    if (normalization) useDocumentStore.getState().execute(normalization)
  }
}

/**
 * Keyboard editing while the Node tool is active: it owns `Delete` (anchors are
 * removed, never layers), the arrow keys and `Ctrl/Cmd+A`. Returns true when the
 * key was consumed, so the global shortcuts leave it alone.
 */
export function handleNodeEditKeyDown(event: KeyboardEvent): boolean {
  if (useToolStore.getState().active !== 'node') return false
  const modifier = event.ctrlKey || event.metaKey

  if (modifier && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'a') {
    event.preventDefault()
    selectAllAnchors()
    return true
  }
  if (modifier || event.altKey) return false

  if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault()
    deleteSelectedAnchors()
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
  if (delta && useNodeEditStore.getState().selected.length > 0) {
    event.preventDefault()
    nudgeSelectedAnchors(delta)
    return true
  }
  return false
}
