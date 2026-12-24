// SPDX-License-Identifier: Apache-2.0
import { untrack } from 'svelte'
import {
  moveAnchors,
  moveHandle,
  nearestPointOnPath,
  parseEditablePath,
  serializeEditablePath,
} from '../engine/path-edit'
import type { AnchorRef, EditablePath } from '../engine/path-edit'
import { applyMatrix, getNodeWorldMatrix, invertMatrix, normalizedBox } from '../model/geometry'
import type { BBox, Matrix } from '../model/geometry'
import type { NodeId, Project, Vec2 } from '../model/types'
import { forAll, SetNodePropsCommand } from '../store/commands'
import { coarsePointer } from './coarse-pointer'
import type { AnchorSelection, Editor } from '../store/editor.svelte'
import { insertAnchorOnSegment, isEditableNode } from '../store/node-edit-actions'
import {
  activateNodeEditing,
  EDITABLE_TYPES,
  parseAnchorAttribute,
  parseHandleAttribute,
  parseSegmentAttribute,
} from './useNodeEditing'

/** One path the Node tool is editing, with the matrix that puts it on screen. */
export interface EditedPath {
  nodeId: NodeId
  path: EditablePath
  /** World matrix of the node: anchors and handles are drawn through it. */
  matrix: Matrix
}

export type CanvasPointerEvent = PointerEvent & { currentTarget: HTMLDivElement }

/**
 * How far from a segment a double click still inserts an anchor, in screen px: half the
 * segment's hit stroke (docs/spec/svg-editor.md, Look: Hit areas), 22 with a coarse pointer.
 */
const SEGMENT_HIT_RADIUS = 8
const COARSE_SEGMENT_HIT_RADIUS = 22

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

let gestureSequence = 0

function nextMergeKey(kind: 'move' | 'handle'): string {
  gestureSequence += 1
  return `node-${kind}-${gestureSequence}`
}

function containsPoint(box: BBox, point: Vec2): boolean {
  return (
    point.x >= box.x &&
    point.x <= box.x + box.width &&
    point.y >= box.y &&
    point.y <= box.y + box.height
  )
}

function sameAnchor(left: AnchorSelection, right: AnchorSelection): boolean {
  return (
    left.nodeId === right.nodeId && left.subpath === right.subpath && left.index === right.index
  )
}

function commitPathData(
  editor: Editor,
  nodeId: NodeId,
  path: EditablePath,
  mergeKey: string,
  label: string,
): void {
  const command = SetNodePropsCommand([nodeId], forAll({ d: serializeEditablePath(path) }))
  command.mergeKey = mergeKey
  command.label = label
  editor.document.execute(command)
}

/**
 * The Node tool: activation, anchor and handle gestures, anchor marquee. The
 * canvas delegates its pointer events here while the tool is active; every
 * document change goes through `execute`, so an anchor drag on an animated path
 * lands on the keyframe at the playhead like any other property edit.
 */
export class NodeEditing {
  marquee = $state.raw<BBox | null>(null)
  readonly #editor: Editor
  #gesture: Gesture | null = null
  #coarse = coarsePointer()
  // Pointer moves rebuild the display project on every frame; parsing the same
  // `d` again is the expensive part, so the edited paths keep their parse.
  #parsed = new Map<string, EditablePath>()
  #displayProject: () => Project
  #toProjectPoint: (clientX: number, clientY: number) => Vec2

  editedPaths = $derived.by((): EditedPath[] => {
    if (this.#editor.tool.active !== 'node') return []
    const project = this.#displayProject()
    const cache = new Map<string, EditablePath>()
    const paths = this.#editor.selection.selectedIds.flatMap((nodeId) => {
      const node = project.nodes[nodeId]
      if (!node || node.type !== 'path' || !isEditableNode(project, nodeId)) return []
      const path = this.#parsed.get(node.d) ?? parseEditablePath(node.d)
      if (!path) return []
      cache.set(node.d, path)
      return [{ nodeId, path, matrix: getNodeWorldMatrix(project, nodeId) }]
    })
    this.#parsed = cache
    return paths
  })

  editedIds: ReadonlySet<NodeId> = $derived(
    new Set(this.editedPaths.map((edited) => edited.nodeId)),
  )

  constructor(
    editor: Editor,
    displayProject: () => Project,
    toProjectPoint: (clientX: number, clientY: number) => Vec2,
  ) {
    this.#editor = editor
    this.#displayProject = displayProject
    this.#toProjectPoint = toProjectPoint

    // Only a choice of the tool or of layers converts: undo and redo must never make a step.
    $effect(() => {
      void editor.selection.chosen
      if (editor.tool.active === 'node')
        untrack(() => activateNodeEditing(editor, editor.selection.selectedIds))
    })
    $effect(() => {
      const active = this.#editor.tool.active
      const selectedIds = this.#editor.selection.selectedIds
      untrack(() => {
        const nodeEdit = this.#editor.nodeEdit
        if (active !== 'node') {
          nodeEdit.clear()
          return
        }
        // Anchors of layers that left the selection are no longer on screen.
        const kept = new Set(selectedIds)
        const selected = nodeEdit.selected
        const remaining = selected.filter((anchor) => kept.has(anchor.nodeId))
        if (remaining.length !== selected.length) nodeEdit.select(remaining)
      })
    })
  }

  #localPoint(inverse: Matrix, clientX: number, clientY: number): Vec2 {
    return applyMatrix(inverse, this.#toProjectPoint(clientX, clientY))
  }

  #startAnchorDrag(event: CanvasPointerEvent, anchor: AnchorSelection): void {
    const store = this.#editor.nodeEdit
    if (event.shiftKey) store.toggle(anchor)
    else if (!store.selected.some((candidate) => sameAnchor(candidate, anchor)))
      store.select([anchor])
    const selection = this.#editor.nodeEdit.selected
    if (!selection.some((candidate) => sameAnchor(candidate, anchor))) return

    const targets = this.editedPaths.flatMap<AnchorDragTarget>((edited) => {
      const refs = selection.filter((candidate) => candidate.nodeId === edited.nodeId)
      if (refs.length === 0) return []
      const inverse = invertMatrix(edited.matrix)
      if (!inverse) return []
      return [
        {
          nodeId: edited.nodeId,
          inverse,
          path: edited.path,
          refs: refs.map(({ subpath, index }) => ({ subpath, index })),
          startLocal: this.#localPoint(inverse, event.clientX, event.clientY),
        },
      ]
    })
    if (targets.length === 0) return

    event.currentTarget.setPointerCapture(event.pointerId)
    this.#gesture = {
      kind: 'anchors',
      pointerId: event.pointerId,
      mergeKey: nextMergeKey('move'),
      targets,
    }
  }

  #startHandleDrag(event: CanvasPointerEvent, anchor: AnchorSelection, side: 'in' | 'out'): void {
    const edited = this.editedPaths.find((candidate) => candidate.nodeId === anchor.nodeId)
    if (!edited) return
    const inverse = invertMatrix(edited.matrix)
    if (!inverse) return

    event.currentTarget.setPointerCapture(event.pointerId)
    this.#gesture = {
      kind: 'handle',
      pointerId: event.pointerId,
      mergeKey: nextMergeKey('handle'),
      nodeId: anchor.nodeId,
      ref: { subpath: anchor.subpath, index: anchor.index },
      side,
      inverse,
      path: edited.path,
    }
  }

  /** Each pointer handler returns true when the Node tool consumed the event. */
  onPointerDown(event: CanvasPointerEvent): boolean {
    if (this.#editor.tool.active !== 'node' || event.button !== 0) return false
    const target = event.target instanceof Element ? event.target : null

    const handle = parseHandleAttribute(
      target?.closest('[data-handle]')?.getAttribute('data-handle'),
    )
    if (handle) {
      this.#startHandleDrag(event, handle.anchor, handle.side)
      return true
    }

    const anchor = parseAnchorAttribute(
      target?.closest('[data-anchor]')?.getAttribute('data-anchor'),
    )
    if (anchor) {
      this.#startAnchorDrag(event, anchor)
      return true
    }

    // The outline of an edited path is not empty canvas: it keeps the anchor
    // selection (and carries the segment hit target).
    if (target?.closest('[data-segment]')) return true

    const nodeId = target?.closest<SVGGElement>('[data-node-id]')?.dataset.nodeId
    if (nodeId && this.#editor.document.project.nodes[nodeId]) {
      if (!this.editedIds.has(nodeId)) {
        const current = this.#editor.selection.selectedIds
        this.#editor.selection.select(event.shiftKey ? [...current, nodeId] : [nodeId])
      }
      return true
    }

    if (!event.shiftKey) this.#editor.nodeEdit.clear()
    const start = this.#toProjectPoint(event.clientX, event.clientY)
    event.currentTarget.setPointerCapture(event.pointerId)
    this.#gesture = {
      kind: 'marquee',
      pointerId: event.pointerId,
      start,
      current: start,
      additive: event.shiftKey,
    }
    this.marquee = normalizedBox(start, start)
    return true
  }

  onPointerMove(event: CanvasPointerEvent): boolean {
    const current = this.#gesture
    if (!current || current.pointerId !== event.pointerId) return false

    if (current.kind === 'marquee') {
      current.current = this.#toProjectPoint(event.clientX, event.clientY)
      this.marquee = normalizedBox(current.start, current.current)
      return true
    }

    if (current.kind === 'anchors') {
      for (const target of current.targets) {
        const point = this.#localPoint(target.inverse, event.clientX, event.clientY)
        const delta = { x: point.x - target.startLocal.x, y: point.y - target.startLocal.y }
        commitPathData(
          this.#editor,
          target.nodeId,
          moveAnchors(target.path, target.refs, delta),
          current.mergeKey,
          'Move anchors',
        )
      }
      return true
    }

    const point = this.#localPoint(current.inverse, event.clientX, event.clientY)
    commitPathData(
      this.#editor,
      current.nodeId,
      moveHandle(current.path, current.ref, current.side, point, event.altKey ? 'free' : 'linked'),
      current.mergeKey,
      'Move handle',
    )
    return true
  }

  onPointerUp(event: CanvasPointerEvent): boolean {
    const current = this.#gesture
    if (!current || current.pointerId !== event.pointerId) return false

    if (current.kind === 'marquee') {
      const box = normalizedBox(current.start, current.current)
      const threshold = 2 / this.#editor.viewport.zoom
      if (box.width >= threshold || box.height >= threshold) {
        const inside = this.editedPaths.flatMap((edited) =>
          edited.path.subpaths.flatMap((subpath, subpathIndex) =>
            subpath.anchors.flatMap((anchor, index) =>
              containsPoint(box, applyMatrix(edited.matrix, anchor.point))
                ? [{ nodeId: edited.nodeId, subpath: subpathIndex, index }]
                : [],
            ),
          ),
        )
        this.#editor.nodeEdit.select(inside, current.additive)
      }
      this.marquee = null
    }

    this.#gesture = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    return true
  }

  /** Double click on a path segment: insert an anchor at the nearest point. */
  #insertOnSegment(event: MouseEvent): boolean {
    const target = document.elementFromPoint(event.clientX, event.clientY)
    const segment = parseSegmentAttribute(
      target?.closest('[data-segment]')?.getAttribute('data-segment'),
    )
    if (!segment) return false
    const edited = this.editedPaths.find((candidate) => candidate.nodeId === segment.nodeId)
    if (!edited) return false
    const inverse = invertMatrix(edited.matrix)
    if (!inverse) return false

    const pointer = this.#toProjectPoint(event.clientX, event.clientY)
    const nearest = nearestPointOnPath(edited.path, applyMatrix(inverse, pointer))
    if (!nearest) return false
    const world = applyMatrix(edited.matrix, nearest.point)
    const zoom = this.#editor.viewport.zoom
    const radius = this.#coarse.current ? COARSE_SEGMENT_HIT_RADIUS : SEGMENT_HIT_RADIUS
    if (Math.hypot(world.x - pointer.x, world.y - pointer.y) * zoom > radius) return false

    insertAnchorOnSegment(this.#editor, segment.nodeId, nearest.subpath, nearest.segment, nearest.t)
    return true
  }

  onDoubleClick(event: MouseEvent): boolean {
    if (this.#editor.tool.active === 'node') return this.#insertOnSegment(event)
    if (this.#editor.tool.active !== 'select') return false
    // The click that starts the selection captures the pointer, which retargets
    // the double click to the viewport, so the shape is looked up by position.
    const target = document.elementFromPoint(event.clientX, event.clientY)
    const nodeId = target?.closest<SVGGElement>('[data-node-id]')?.dataset.nodeId
    if (!nodeId) return false
    const project = this.#editor.document.project
    const node = project.nodes[nodeId]
    if (!node || !EDITABLE_TYPES.has(node.type) || !isEditableNode(project, nodeId)) return false

    if (!this.#editor.selection.selectedIds.includes(nodeId)) {
      this.#editor.selection.select([nodeId])
    }
    this.#editor.tool.setTool('node')
    return true
  }
}
