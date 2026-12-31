// SPDX-License-Identifier: Apache-2.0
import {
  applyMatrix,
  getNodeWorldMatrix,
  invertMatrix,
  parentIndex,
  type Matrix,
} from '../model/geometry'
import {
  isHandledShape,
  SQUARE_CORNERS,
  transformIsFree,
  type HandledShape,
  type ShapePatch,
} from '../model/handled-shape'
import type { ShapeHandle, ShapeHandleName } from '../model/shape-handles'
import type { NodeId, Project, Vec2 } from '../model/types'
import { forAll, SetNodePropsCommand } from '../store/commands'
import type { Editor } from '../store/editor.svelte'
import { isEditableNode } from '../store/node-edit-actions'
import { nextMergeKey } from './canvas-interaction-helpers'
import type { CanvasPointerEvent } from './NodeEditing.svelte'
import { handleKit } from '../lazy-parts'

/** The shape whose own handles show, and where they are on the artboard. */
export interface ShapeHandleTarget {
  nodeId: NodeId
  handles: Array<ShapeHandle & { world: Vec2 }>
}

/** How far the pointer moves (screen px) before a press on stacked handles picks one. */
const PICK_DISTANCE = 3
/** Handles closer than this (screen px) are stacked: the first move picks one. */
const STACKED = 0.5
/** How far in from the top-right corner (screen px) the rounding handles stay at least. */
const ROUNDING_INSET = 16

/**
 * Snaps a dragged corner (an artboard point) as a resize snaps its edge, and shows the
 * guides; the canvas's own snapping (View › Snap, Ctrl suspends it).
 */
export type SnapPoint = (point: Vec2, nodeId: NodeId, event: CanvasPointerEvent) => Vec2

/** The handles that drag a rectangle's corner, which snap. */
const CORNERS = new Set<ShapeHandleName>(['rect-origin', 'rect-size'])

const LABELS: Record<ShapeHandleName, string> = {
  'rect-origin': 'Resize rectangle',
  'rect-size': 'Resize rectangle',
  'rect-rx': 'Round corners',
  'rect-ry': 'Round corners',
  'ellipse-rx': 'Set ellipse radius',
  'ellipse-ry': 'Set ellipse radius',
  'arc-start': 'Set arc',
  'arc-end': 'Set arc',
}

interface Gesture {
  pointerId: number
  nodeId: NodeId
  /** the shape as the drag started */
  node: HandledShape
  /** the shape's own coordinates → world, and back, as the drag started */
  matrix: Matrix
  inverse: Matrix
  /** one handle, or several stacked ones until the first move picks */
  handles: ShapeHandleName[]
  startClient: Vec2
  startLocal: Vec2
  /** from the handle's value to where it was pressed (own coordinates) */
  grab: Vec2
  moved: boolean
  mergeKey: string
}

/**
 * The rectangle's and the ellipse's own handles on the canvas (docs/spec/svg-editor.md,
 * Shape handles): with the Select or Node tool and exactly one rectangle or ellipse
 * selected. The canvas hands its pointer events here first; each drag is one undo step.
 */
export class ShapeHandles {
  readonly #editor: Editor
  readonly #displayProject: () => Project
  readonly #toProjectPoint: (clientX: number, clientY: number) => Vec2
  readonly #snap: SnapPoint
  #gesture: Gesture | null = null

  target = $derived.by((): ShapeHandleTarget | null => {
    const tool = this.#editor.tool.active
    const ids = this.#editor.selection.selectedIds
    if ((tool !== 'select' && tool !== 'node') || ids.length !== 1) return null
    const project = this.#displayProject()
    const node = project.nodes[ids[0]!]
    if (!isHandledShape(node)) return null
    // one index for both walks up the groups: without it each step searches the whole document
    const parents = parentIndex(project)
    if (!isEditableNode(project, node.id, parents)) return null
    // the handles load with the first rectangle or ellipse selected; until then it scales
    // by the selection box (a failed load is tried again with the next selection)
    const kit = handleKit.need(() => {})
    if (!kit) return null
    const matrix = getNodeWorldMatrix(project, node.id, parents)
    const origin = transformIsFree(
      this.#editor.document.project.nodes[node.id] ?? node,
      this.#editor.document.project.tracks,
      this.#editor.timeline.autoKey,
    )
    // the rounding handles stay ROUNDING_INSET screen px in from the corner's scale handle
    const zoom = this.#editor.viewport.zoom || 1
    const inset = {
      x: ROUNDING_INSET / zoom / (Math.hypot(matrix.a, matrix.b) || 1),
      y: ROUNDING_INSET / zoom / (Math.hypot(matrix.c, matrix.d) || 1),
    }
    return {
      nodeId: node.id,
      handles: kit.shapeHandles(node, { origin, inset }).map((handle) => ({
        ...handle,
        world: applyMatrix(matrix, handle.point),
      })),
    }
  })

  constructor(
    editor: Editor,
    displayProject: () => Project,
    toProjectPoint: (clientX: number, clientY: number) => Vec2,
    snap: SnapPoint = (point) => point,
  ) {
    this.#editor = editor
    this.#displayProject = displayProject
    this.#toProjectPoint = toProjectPoint
    this.#snap = snap
  }

  /** The Node tool shows only these handles on its shape, no scale box. */
  get hidesSelectionBox(): NodeId | null {
    return this.#editor.tool.active === 'node' ? (this.target?.nodeId ?? null) : null
  }

  #local(gesture: Gesture, event: PointerEvent): Vec2 {
    return applyMatrix(gesture.inverse, this.#toProjectPoint(event.clientX, event.clientY))
  }

  /** Each pointer handler returns true when the event was a shape handle's. */
  onPointerDown(event: CanvasPointerEvent): boolean {
    const target = this.target
    const element = event.target instanceof Element ? event.target : null
    const name = overlayHandle(element, 'data-shape-handle')
    const pressed = target?.handles.find((handle) => handle.name === name)
    if (!target || !pressed || event.button !== 0) return false
    const project = this.#displayProject()
    const node = project.nodes[target.nodeId]
    const matrix = getNodeWorldMatrix(project, target.nodeId)
    const inverse = invertMatrix(matrix)
    if (!isHandledShape(node) || !inverse) return false
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    const stacked = STACKED / (this.#editor.viewport.zoom || 1)
    const handles = target.handles
      .filter(
        (handle) =>
          Math.hypot(handle.world.x - pressed.world.x, handle.world.y - pressed.world.y) <= stacked,
      )
      .map((handle) => handle.name)
    const gesture: Gesture = {
      pointerId: event.pointerId,
      nodeId: target.nodeId,
      node,
      matrix,
      inverse,
      handles,
      startClient: { x: event.clientX, y: event.clientY },
      startLocal: { x: 0, y: 0 },
      grab: { x: 0, y: 0 },
      moved: false,
      mergeKey: nextMergeKey('shape-handle'),
    }
    gesture.startLocal = this.#local(gesture, event)
    // a drag moves the handle's value by the pointer's move: a press alone changes nothing
    gesture.grab = {
      x: gesture.startLocal.x - pressed.value.x,
      y: gesture.startLocal.y - pressed.value.y,
    }
    this.#gesture = gesture
    return true
  }

  onPointerMove(event: CanvasPointerEvent): boolean {
    const gesture = this.#gesture
    // a gesture starts only on a handle, so the kit is there
    const kit = handleKit.component
    if (!gesture || gesture.pointerId !== event.pointerId || !kit) return false
    if (!gesture.moved) {
      const distance = Math.hypot(
        event.clientX - gesture.startClient.x,
        event.clientY - gesture.startClient.y,
      )
      if (distance < PICK_DISTANCE) return true
      gesture.moved = true
      const local = this.#local(gesture, event)
      const move = { x: local.x - gesture.startLocal.x, y: local.y - gesture.startLocal.y }
      gesture.handles = [kit.pickHandle(gesture.node, gesture.handles, move)]
    }
    const local = this.#local(gesture, event)
    const name = gesture.handles[0]!
    let dragged = { x: local.x - gesture.grab.x, y: local.y - gesture.grab.y }
    // a rectangle's corner snaps on the artboard, as a resized edge does
    if (CORNERS.has(name)) {
      const world = this.#snap(applyMatrix(gesture.matrix, dragged), gesture.nodeId, event)
      dragged = applyMatrix(gesture.inverse, world)
    }
    const patch = kit.dragShapeHandle(
      gesture.node,
      name,
      dragged,
      event.ctrlKey || event.metaKey,
      local,
    )
    this.#commit(gesture, patch)
    return true
  }

  onPointerUp(event: CanvasPointerEvent): boolean {
    const gesture = this.#gesture
    if (!gesture || gesture.pointerId !== event.pointerId) return false
    // the release counts where it happens (an arc dropped inside or outside), past the
    // drag threshold too after only a tiny move
    this.onPointerMove(event)
    this.#gesture = null
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId)
    // Ctrl+click on a rounding handle squares the corners (Inkscape)
    const rounding = gesture.handles.some((name) => name === 'rect-rx' || name === 'rect-ry')
    if (!gesture.moved && rounding && (event.ctrlKey || event.metaKey))
      this.#commit({ ...gesture, handles: ['rect-rx'] }, SQUARE_CORNERS)
    return true
  }

  #commit(gesture: Gesture, patch: ShapePatch): void {
    if (Object.keys(patch).length === 0) return
    const command = SetNodePropsCommand([gesture.nodeId], forAll(patch))
    command.mergeKey = gesture.mergeKey
    command.label = LABELS[gesture.handles[0]!]
    this.#editor.document.execute(command)
  }
}

/**
 * The handle an element belongs to: its `attribute`'s value on the editor's own overlay
 * only. Artwork may carry any attribute (an imported `data-transform-handle`), and its
 * layers sit under a `data-node-id`, which the overlay never does.
 */
export function overlayHandle(element: Element | null, attribute: string): string | null {
  const handle = element?.closest(`[${attribute}]`)
  return !handle || handle.closest('[data-node-id]') ? null : handle.getAttribute(attribute)
}
