import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react'
import type { EditedPath } from '../components/CanvasStage/NodeEditOverlay'
import {
  moveAnchors,
  moveHandle,
  nearestPointOnPath,
  parseEditablePath,
  serializeEditablePath,
} from '../engine/path-edit'
import type { AnchorRef, EditablePath } from '../engine/path-edit'
import { applyMatrix, getNodeWorldMatrix, invertMatrix } from '../model/geometry'
import type { BBox, Matrix } from '../model/geometry'
import type { NodeId, Project, Vec2 } from '../model/types'
import { SetNodePropsCommand } from '../store/commands'
import { useDocumentStore } from '../store/document'
import { useNodeEditStore } from '../store/node-edit'
import type { AnchorSelection } from '../store/node-edit'
import {
  deleteSelectedAnchors,
  insertAnchorOnSegment,
  isEditableNode,
  nudgeSelectedAnchors,
  selectAllAnchors,
} from '../store/node-edit-actions'
import { ConvertToPathCommand, NormalizePathCommand } from '../store/path-commands'
import { useSelectionStore } from '../store/selection'
import { useToolStore } from '../store/tool'

/** Node types the Node tool can edit, directly or after an implicit conversion. */
const EDITABLE_TYPES = new Set(['path', 'rect', 'ellipse', 'line', 'polygon'])

/** How far from a segment a double click still inserts an anchor, in screen px. */
const SEGMENT_HIT_RADIUS = 6

/** Arrow key steps, in document units. */
const NUDGE_STEP = 1
const NUDGE_STEP_LARGE = 10

interface AnchorDragTarget {
  nodeId: NodeId
  /** World → local matrix of the node, captured when the drag started. */
  inverse: Matrix
  path: EditablePath
  refs: AnchorRef[]
  startLocal: Vec2
}

type Gesture =
  | { kind: 'anchors'; pointerId: number; mergeKey: string; targets: AnchorDragTarget[] }
  | {
      kind: 'handle'
      pointerId: number
      mergeKey: string
      nodeId: NodeId
      ref: AnchorRef
      side: 'in' | 'out'
      inverse: Matrix
      path: EditablePath
    }
  | { kind: 'marquee'; pointerId: number; start: Vec2; current: Vec2; additive: boolean }

export interface NodeEditing {
  editedPaths: EditedPath[];
  editedIds: ReadonlySet<NodeId>;
  marquee: BBox | null;
  /** Each returns true when the Node tool consumed the event. */
  onPointerDown(event: ReactPointerEvent<HTMLDivElement>): boolean;
  onPointerMove(event: ReactPointerEvent<HTMLDivElement>): boolean;
  onPointerUp(event: ReactPointerEvent<HTMLDivElement>): boolean;
  onDoubleClick(event: ReactMouseEvent<HTMLDivElement>): boolean;
}

let gestureSequence = 0

function nextMergeKey(kind: 'move' | 'handle'): string {
  gestureSequence += 1
  return `node-${kind}-${gestureSequence}`
}

function normalizedBox(start: Vec2, end: Vec2): BBox {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
  }
}

function containsPoint(box: BBox, point: Vec2): boolean {
  return point.x >= box.x && point.x <= box.x + box.width
    && point.y >= box.y && point.y <= box.y + box.height
}

function sameAnchor(left: AnchorSelection, right: AnchorSelection): boolean {
  return left.nodeId === right.nodeId && left.subpath === right.subpath && left.index === right.index
}

/** `<nodeId>:<subpath>:<index>` and `<nodeId>:<subpath>:<index>:<side>`. */
function parseAnchorAttribute(value: string | null | undefined): AnchorSelection | null {
  if (!value) return null
  const parts = value.split(':')
  if (parts.length < 3) return null
  const index = Number(parts.pop())
  const subpath = Number(parts.pop())
  const nodeId = parts.join(':')
  if (!nodeId || !Number.isInteger(subpath) || !Number.isInteger(index)) return null
  return { nodeId, subpath, index }
}

function parseHandleAttribute(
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
function parseSegmentAttribute(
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
function activateNodeEditing(ids: NodeId[]): void {
  const editable = ids.filter((id) => isEditableNode(useDocumentStore.getState().project, id))
  const conversion = ConvertToPathCommand(editable)
  if (conversion) useDocumentStore.getState().execute(conversion)
  for (const id of editable) {
    const normalization = NormalizePathCommand(id)
    if (normalization) useDocumentStore.getState().execute(normalization)
  }
}

/**
 * The Node tool: activation, anchor and handle gestures, anchor marquee. The
 * canvas hook delegates its pointer events here while the tool is active; every
 * document change goes through `execute`, so an anchor drag on an animated path
 * lands on the keyframe at the playhead like any other property edit.
 */
export function useNodeEditing(
  displayProject: Project,
  toProjectPoint: (clientX: number, clientY: number) => Vec2,
  zoom: number,
): NodeEditing {
  const activeTool = useToolStore((state) => state.active)
  const selectedIds = useSelectionStore((state) => state.selectedIds)
  const gesture = useRef<Gesture | null>(null)
  const [marquee, setMarquee] = useState<BBox | null>(null)
  // Pointer moves rebuild `displayProject` on every frame; parsing the same `d`
  // again is the expensive part, so the edited paths keep their parse.
  const parsed = useRef(new Map<string, EditablePath>())

  const editedPaths = useMemo<EditedPath[]>(() => {
    if (activeTool !== 'node') return []
    const cache = new Map<string, EditablePath>()
    const paths = selectedIds.flatMap((nodeId) => {
      const node = displayProject.nodes[nodeId]
      if (!node || node.type !== 'path' || !isEditableNode(displayProject, nodeId)) return []
      const path = parsed.current.get(node.d) ?? parseEditablePath(node.d)
      if (!path) return []
      cache.set(node.d, path)
      return [{ nodeId, path, matrix: getNodeWorldMatrix(displayProject, nodeId) }]
    })
    parsed.current = cache
    return paths
  }, [activeTool, displayProject, selectedIds])

  const editedIds = useMemo(
    () => new Set(editedPaths.map((edited) => edited.nodeId)),
    [editedPaths],
  )

  useEffect(() => {
    if (activeTool !== 'node') {
      useNodeEditStore.getState().clear()
      return
    }
    activateNodeEditing(selectedIds)
    // Anchors of layers that left the selection are no longer on screen.
    const kept = new Set(selectedIds)
    const selected = useNodeEditStore.getState().selected
    const remaining = selected.filter((anchor) => kept.has(anchor.nodeId))
    if (remaining.length !== selected.length) useNodeEditStore.getState().select(remaining)
  }, [activeTool, selectedIds])

  const localPoint = useCallback((inverse: Matrix, clientX: number, clientY: number): Vec2 => (
    applyMatrix(inverse, toProjectPoint(clientX, clientY))
  ), [toProjectPoint])

  const commitPathData = useCallback((
    nodeId: NodeId,
    path: EditablePath,
    mergeKey: string,
    label: string,
  ) => {
    const command = SetNodePropsCommand([nodeId], { d: serializeEditablePath(path) })
    command.mergeKey = mergeKey
    command.label = label
    useDocumentStore.getState().execute(command)
  }, [])

  const startAnchorDrag = useCallback((
    event: ReactPointerEvent<HTMLDivElement>,
    anchor: AnchorSelection,
  ) => {
    const store = useNodeEditStore.getState()
    if (event.shiftKey) store.toggle(anchor)
    else if (!store.selected.some((candidate) => sameAnchor(candidate, anchor))) store.select([anchor])
    const selection = useNodeEditStore.getState().selected
    if (!selection.some((candidate) => sameAnchor(candidate, anchor))) return

    const targets = editedPaths.flatMap<AnchorDragTarget>((edited) => {
      const refs = selection.filter((candidate) => candidate.nodeId === edited.nodeId)
      if (refs.length === 0) return []
      const inverse = invertMatrix(edited.matrix)
      if (!inverse) return []
      return [{
        nodeId: edited.nodeId,
        inverse,
        path: edited.path,
        refs: refs.map(({ subpath, index }) => ({ subpath, index })),
        startLocal: localPoint(inverse, event.clientX, event.clientY),
      }]
    })
    if (targets.length === 0) return

    event.currentTarget.setPointerCapture(event.pointerId)
    gesture.current = {
      kind: 'anchors',
      pointerId: event.pointerId,
      mergeKey: nextMergeKey('move'),
      targets,
    }
  }, [editedPaths, localPoint])

  const startHandleDrag = useCallback((
    event: ReactPointerEvent<HTMLDivElement>,
    anchor: AnchorSelection,
    side: 'in' | 'out',
  ) => {
    const edited = editedPaths.find((candidate) => candidate.nodeId === anchor.nodeId)
    if (!edited) return
    const inverse = invertMatrix(edited.matrix)
    if (!inverse) return

    event.currentTarget.setPointerCapture(event.pointerId)
    gesture.current = {
      kind: 'handle',
      pointerId: event.pointerId,
      mergeKey: nextMergeKey('handle'),
      nodeId: anchor.nodeId,
      ref: { subpath: anchor.subpath, index: anchor.index },
      side,
      inverse,
      path: edited.path,
    }
  }, [editedPaths])

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>): boolean => {
    if (useToolStore.getState().active !== 'node' || event.button !== 0) return false
    const target = event.target instanceof Element ? event.target : null

    const handle = parseHandleAttribute(target?.closest('[data-handle]')?.getAttribute('data-handle'))
    if (handle) {
      startHandleDrag(event, handle.anchor, handle.side)
      return true
    }

    const anchor = parseAnchorAttribute(target?.closest('[data-anchor]')?.getAttribute('data-anchor'))
    if (anchor) {
      startAnchorDrag(event, anchor)
      return true
    }

    // The outline of an edited path is not empty canvas: it keeps the anchor
    // selection (and carries the segment hit target).
    if (target?.closest('[data-segment]')) return true

    const nodeId = target?.closest<SVGGElement>('[data-node-id]')?.dataset.nodeId
    if (nodeId && useDocumentStore.getState().project.nodes[nodeId]) {
      if (!editedIds.has(nodeId)) {
        const current = useSelectionStore.getState().selectedIds
        useSelectionStore.getState().select(event.shiftKey ? [...current, nodeId] : [nodeId])
      }
      return true
    }

    if (!event.shiftKey) useNodeEditStore.getState().clear()
    const start = toProjectPoint(event.clientX, event.clientY)
    event.currentTarget.setPointerCapture(event.pointerId)
    gesture.current = {
      kind: 'marquee',
      pointerId: event.pointerId,
      start,
      current: start,
      additive: event.shiftKey,
    }
    setMarquee(normalizedBox(start, start))
    return true
  }, [editedIds, startAnchorDrag, startHandleDrag, toProjectPoint])

  const onPointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>): boolean => {
    const current = gesture.current
    if (!current || current.pointerId !== event.pointerId) return false

    if (current.kind === 'marquee') {
      current.current = toProjectPoint(event.clientX, event.clientY)
      setMarquee(normalizedBox(current.start, current.current))
      return true
    }

    if (current.kind === 'anchors') {
      for (const target of current.targets) {
        const point = localPoint(target.inverse, event.clientX, event.clientY)
        const delta = { x: point.x - target.startLocal.x, y: point.y - target.startLocal.y }
        commitPathData(
          target.nodeId,
          moveAnchors(target.path, target.refs, delta),
          current.mergeKey,
          'Move anchors',
        )
      }
      return true
    }

    const point = localPoint(current.inverse, event.clientX, event.clientY)
    commitPathData(
      current.nodeId,
      moveHandle(current.path, current.ref, current.side, point, event.altKey ? 'free' : 'linked'),
      current.mergeKey,
      'Move handle',
    )
    return true
  }, [commitPathData, localPoint, toProjectPoint])

  const onPointerUp = useCallback((event: ReactPointerEvent<HTMLDivElement>): boolean => {
    const current = gesture.current
    if (!current || current.pointerId !== event.pointerId) return false

    if (current.kind === 'marquee') {
      const box = normalizedBox(current.start, current.current)
      const threshold = 2 / zoom
      if (box.width >= threshold || box.height >= threshold) {
        const inside = editedPaths.flatMap((edited) => (
          edited.path.subpaths.flatMap((subpath, subpathIndex) => (
            subpath.anchors.flatMap((anchor, index) => (
              containsPoint(box, applyMatrix(edited.matrix, anchor.point))
                ? [{ nodeId: edited.nodeId, subpath: subpathIndex, index }]
                : []
            ))
          ))
        ))
        useNodeEditStore.getState().select(inside, current.additive)
      }
      setMarquee(null)
    }

    gesture.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    return true
  }, [editedPaths, zoom])

  /** Double click on a path segment: insert an anchor at the nearest point. */
  const insertOnSegment = useCallback((event: ReactMouseEvent<HTMLDivElement>): boolean => {
    const target = document.elementFromPoint(event.clientX, event.clientY)
    const segment = parseSegmentAttribute(target?.closest('[data-segment]')?.getAttribute('data-segment'))
    if (!segment) return false
    const edited = editedPaths.find((candidate) => candidate.nodeId === segment.nodeId)
    if (!edited) return false
    const inverse = invertMatrix(edited.matrix)
    if (!inverse) return false

    const pointer = toProjectPoint(event.clientX, event.clientY)
    const nearest = nearestPointOnPath(edited.path, applyMatrix(inverse, pointer))
    if (!nearest) return false
    const world = applyMatrix(edited.matrix, nearest.point)
    if (Math.hypot(world.x - pointer.x, world.y - pointer.y) * zoom > SEGMENT_HIT_RADIUS) return false

    insertAnchorOnSegment(segment.nodeId, nearest.subpath, nearest.segment, nearest.t)
    return true
  }, [editedPaths, toProjectPoint, zoom])

  const onDoubleClick = useCallback((event: ReactMouseEvent<HTMLDivElement>): boolean => {
    if (useToolStore.getState().active === 'node') return insertOnSegment(event)
    if (useToolStore.getState().active !== 'select') return false
    // The click that starts the selection captures the pointer, which retargets
    // the double click to the viewport, so the shape is looked up by position.
    const target = document.elementFromPoint(event.clientX, event.clientY)
    const nodeId = target?.closest<SVGGElement>('[data-node-id]')?.dataset.nodeId
    if (!nodeId) return false
    const project = useDocumentStore.getState().project
    const node = project.nodes[nodeId]
    if (!node || !EDITABLE_TYPES.has(node.type) || !isEditableNode(project, nodeId)) return false

    if (!useSelectionStore.getState().selectedIds.includes(nodeId)) {
      useSelectionStore.getState().select([nodeId])
    }
    useToolStore.getState().setTool('node')
    return true
  }, [insertOnSegment])

  return useMemo(() => ({
    editedPaths,
    editedIds,
    marquee,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onDoubleClick,
  }), [editedIds, editedPaths, marquee, onDoubleClick, onPointerDown, onPointerMove, onPointerUp])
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
