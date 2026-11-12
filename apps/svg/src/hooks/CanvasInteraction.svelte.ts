// SPDX-License-Identifier: Apache-2.0
import { on } from 'svelte/events'
import {
  createEllipse,
  createLine,
  createPath,
  createPolygon,
  createRect,
  createText,
} from '../model/factories'
import {
  applyMatrix,
  findParentId,
  getNodeParentWorldMatrix,
  getNodeWorldBBox,
  getNodeWorldMatrix,
  invertMatrix,
  normalizedBox,
  unionBBoxes,
} from '../model/geometry'
import type { BBox, Matrix } from '../model/geometry'
import { SNAP_PX, snapBox, snapGuides, snapOffset, snapTargets } from '../model/snap'
import type { SnapGuide, SnapTargets } from '../model/snap'
import type { BoneId, NodeId, PathNode, Project, Transform, Vec2 } from '../model/types'
import { boneTip } from '../bones/edit'
import {
  addBoneByDrag,
  BONE_TIP_SNAP_PX,
  moveBonePivot,
  rotateBoneToward,
} from '../store/bone-actions'
import { SetNodePropsCommand } from '../store/commands'
import type { NodePropsPatch } from '../store/commands'
import { duplicateSelection } from '../store/editor-actions'
import type { Editor, ToolName } from '../store/editor.svelte'
import { isEditableNode } from '../store/node-edit-actions'
import { pictureFileOf, placeDomFile } from '../store/place-image'
import { AddNodeCommand } from '../store/structure-commands'
import { isEditableTarget } from '../utils/dom'
import { NodeEditing } from './NodeEditing.svelte'
import type { CanvasPointerEvent } from './NodeEditing.svelte'

export type ScaleHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
type TransformHandle = ScaleHandle | 'rotate'

interface TransformSnapshot {
  id: NodeId
  transform: Transform
  parentInverse: Matrix
  anchorWorld: Vec2
}

interface ShapeDraft {
  tool: 'rect' | 'ellipse' | 'line'
  start: Vec2
  end: Vec2
}

interface PenAnchor {
  point: Vec2
  in: Vec2
  out: Vec2
}

interface TextDraft {
  /** The baseline start of the input, in artboard units. */
  point: Vec2
  value: string
  /** The text layer edited in place; a new text layer when absent. */
  nodeId?: NodeId
  /** The text's size on the artboard, in artboard units. */
  fontSize?: number
}

type Gesture =
  | { kind: 'pan'; pointerId: number; startClient: Vec2; startPan: Vec2 }
  | { kind: 'marquee'; pointerId: number; start: Vec2; current: Vec2; additive: boolean }
  | {
      kind: 'move'
      pointerId: number
      start: Vec2
      nodes: TransformSnapshot[]
      mergeKey: string
      /** The moving selection's box when the drag started. */
      box: BBox | null
      /** Alt was held: the first move duplicates the selection and moves the copies. */
      duplicate: boolean
      /** Computed on the first snapping move (after an Alt-drag's copy exists). */
      targets: SnapTargets | null
    }
  | {
      kind: 'scale'
      pointerId: number
      bbox: BBox
      handle: ScaleHandle
      nodes: TransformSnapshot[]
      mergeKey: string
      targets: SnapTargets | null
    }
  | {
      kind: 'rotate'
      pointerId: number
      pivot: Vec2
      startAngle: number
      nodes: TransformSnapshot[]
      mergeKey: string
    }
  | { kind: 'draw'; pointerId: number; tool: ShapeDraft['tool']; start: Vec2; current: Vec2 }
  | { kind: 'pen'; pointerId: number; start: Vec2; current: Vec2 }
  | { kind: 'bone-draw'; pointerId: number; start: Vec2; current: Vec2 }
  | { kind: 'bone-rotate'; pointerId: number; boneId: BoneId; mergeKey: string }
  | { kind: 'bone-move'; pointerId: number; boneId: BoneId; mergeKey: string }

/** A Bone-tool drag in progress, from the pivot to the pointer. */
interface BoneDraft {
  start: Vec2
  end: Vec2
}

/** Which part of a bone the overlay's hit areas name (`data-bone-part`). */
type BonePart = 'body' | 'tip' | 'joint'

let gestureSequence = 0

function nextMergeKey(kind: string): string {
  gestureSequence += 1
  return `canvas-${kind}-${gestureSequence}`
}

function boxesIntersect(a: BBox, b: BBox): boolean {
  return (
    a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y
  )
}

function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function constrainedEnd(tool: ShapeDraft['tool'], start: Vec2, end: Vec2, shift: boolean): Vec2 {
  if (!shift) return end
  const dx = end.x - start.x
  const dy = end.y - start.y
  if (tool === 'line') {
    const length = Math.hypot(dx, dy)
    const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4)
    return { x: start.x + Math.cos(angle) * length, y: start.y + Math.sin(angle) * length }
  }
  const size = Math.max(Math.abs(dx), Math.abs(dy))
  return {
    x: start.x + (dx < 0 ? -size : size),
    y: start.y + (dy < 0 ? -size : size),
  }
}

/** Visible leaf shapes; locked ones too with `includeLocked`; never inside `skip`. */
function visibleLeafIds(
  project: Project,
  includeLocked = false,
  skip: ReadonlySet<NodeId> = new Set(),
): NodeId[] {
  const result: NodeId[] = []
  const visit = (id: NodeId, hidden: boolean, locked: boolean, ancestors: Set<NodeId>) => {
    const node = project.nodes[id]
    if (!node || ancestors.has(id) || skip.has(id)) return
    const nextHidden = hidden || !node.visible
    const nextLocked = locked || node.locked
    if (nextHidden || (nextLocked && !includeLocked)) return
    if (node.type !== 'group') {
      result.push(id)
      return
    }
    const nextAncestors = new Set(ancestors).add(id)
    node.children.forEach((childId) => visit(childId, nextHidden, nextLocked, nextAncestors))
  }
  project.rootIds.forEach((id) => visit(id, false, false, new Set()))
  return result
}

function withoutSelectedAncestors(project: Project, selectedIds: NodeId[]): NodeId[] {
  const selected = new Set(selectedIds)
  return selectedIds.filter((id) => {
    const visited = new Set<NodeId>([id])
    let parentId = findParentId(project, id)
    while (parentId && !visited.has(parentId)) {
      if (selected.has(parentId)) return false
      visited.add(parentId)
      parentId = findParentId(project, parentId)
    }
    return true
  })
}

function snapshotsFor(project: Project, ids: NodeId[]): TransformSnapshot[] {
  return withoutSelectedAncestors(project, ids).flatMap((id) => {
    const node = project.nodes[id]
    if (!node) return []
    const parentInverse = invertMatrix(getNodeParentWorldMatrix(project, id))
    if (!parentInverse) return []
    return [
      {
        id,
        transform: { ...node.transform },
        parentInverse,
        anchorWorld: applyMatrix(getNodeWorldMatrix(project, id), {
          x: node.transform.anchorX,
          y: node.transform.anchorY,
        }),
      },
    ]
  })
}

function parentVector(inverse: Matrix, delta: Vec2): Vec2 {
  const origin = applyMatrix(inverse, { x: 0, y: 0 })
  const point = applyMatrix(inverse, delta)
  return { x: point.x - origin.x, y: point.y - origin.y }
}

function positionFromWorldAnchor(
  snapshot: TransformSnapshot,
  anchorWorld: Vec2,
): Pick<Transform, 'x' | 'y'> {
  const parentPoint = applyMatrix(snapshot.parentInverse, anchorWorld)
  return {
    x: parentPoint.x - snapshot.transform.anchorX,
    y: parentPoint.y - snapshot.transform.anchorY,
  }
}

function scaleFactors(handle: ScaleHandle, bbox: BBox, point: Vec2, proportional: boolean): Vec2 {
  const horizontal = handle.includes('w') ? -1 : handle.includes('e') ? 1 : 0
  const vertical = handle.includes('n') ? -1 : handle.includes('s') ? 1 : 0
  const fixedX =
    horizontal < 0 ? bbox.x + bbox.width : horizontal > 0 ? bbox.x : bbox.x + bbox.width / 2
  const fixedY =
    vertical < 0 ? bbox.y + bbox.height : vertical > 0 ? bbox.y : bbox.y + bbox.height / 2
  const startX = horizontal < 0 ? bbox.x : horizontal > 0 ? bbox.x + bbox.width : fixedX
  const startY = vertical < 0 ? bbox.y : vertical > 0 ? bbox.y + bbox.height : fixedY
  let x = horizontal === 0 || bbox.width === 0 ? 1 : (point.x - fixedX) / (startX - fixedX)
  let y = vertical === 0 || bbox.height === 0 ? 1 : (point.y - fixedY) / (startY - fixedY)
  x = Math.max(0.02, x)
  y = Math.max(0.02, y)

  if (proportional) {
    const factor =
      horizontal === 0 ? y : vertical === 0 ? x : Math.abs(x - 1) >= Math.abs(y - 1) ? x : y
    x = factor
    y = factor
  }
  return { x, y }
}

function scaleFixedPoint(handle: ScaleHandle, bbox: BBox): Vec2 {
  return {
    x: handle.includes('w')
      ? bbox.x + bbox.width
      : handle.includes('e')
        ? bbox.x
        : bbox.x + bbox.width / 2,
    y: handle.includes('n')
      ? bbox.y + bbox.height
      : handle.includes('s')
        ? bbox.y
        : bbox.y + bbox.height / 2,
  }
}

/** The guides on the dragged edges of a resized box (Shift may move them off the pointer). */
function scaledEdgeGuides(
  handle: ScaleHandle,
  bbox: BBox,
  fixed: Vec2,
  factors: Vec2,
  targets: SnapTargets,
): SnapGuide[] {
  const x1 = fixed.x + (bbox.x - fixed.x) * factors.x
  const x2 = fixed.x + (bbox.x + bbox.width - fixed.x) * factors.x
  const y1 = fixed.y + (bbox.y - fixed.y) * factors.y
  const y2 = fixed.y + (bbox.y + bbox.height - fixed.y) * factors.y
  const box = normalizedBox({ x: x1, y: y1 }, { x: x2, y: y2 })
  const edgeX = handle.includes('w') ? x1 : handle.includes('e') ? x2 : null
  const edgeY = handle.includes('n') ? y1 : handle.includes('s') ? y2 : null
  const on = (edge: number | null, position: number) =>
    edge !== null && Math.abs(edge - position) < 1e-6
  return snapGuides(box, targets).filter((guide) =>
    on(guide.axis === 'x' ? edgeX : edgeY, guide.position),
  )
}

function number(value: number): string {
  return String(Number(value.toFixed(3)))
}

export function penPath(anchors: PenAnchor[], closed = false): string {
  if (anchors.length === 0) return ''
  const origin = anchors[0].point
  const local = (point: Vec2) => `${number(point.x - origin.x)} ${number(point.y - origin.y)}`
  let d = `M ${local(anchors[0].point)}`
  for (let index = 1; index < anchors.length; index += 1) {
    const previous = anchors[index - 1]
    const current = anchors[index]
    d += ` C ${local(previous.out)} ${local(current.in)} ${local(current.point)}`
  }
  if (closed && anchors.length > 1) {
    const previous = anchors.at(-1)!
    const current = anchors[0]
    d += ` C ${local(previous.out)} ${local(current.in)} ${local(current.point)} Z`
  }
  return d
}

/**
 * Pointer, wheel and keyboard interaction of the canvas: selection, transform
 * handles, panning, zoom and the drawing tools. The Node tool's gestures are
 * delegated to `NodeEditing`.
 */
export class CanvasInteraction {
  shapeDraft = $state.raw<ShapeDraft | null>(null)
  polygonPoints = $state.raw<Vec2[]>([])
  /** The pointer between polygon clicks: the draft draws a line to it. */
  polygonPointer = $state.raw<Vec2 | null>(null)
  penAnchors = $state.raw<PenAnchor[]>([])
  penPointer = $state.raw<Vec2 | null>(null)
  textDraft = $state.raw<TextDraft | null>(null)
  boneDraft = $state.raw<BoneDraft | null>(null)
  /** The layer menu opened by a right-click on a shape, at the pointer. */
  contextMenu = $state.raw<{ x: number; y: number; nodeId: NodeId } | null>(null)
  spacePressed = $state(false)
  isPanning = $state(false)
  readonly nodeEditing: NodeEditing
  /** Guide lines of the snap in force while a move or resize drags. */
  snapGuides = $state.raw<SnapGuide[]>([])
  #marquee = $state.raw<BBox | null>(null)
  #gesture: Gesture | null = null
  readonly #editor: Editor
  #workspace: () => HTMLDivElement | undefined
  #svg: () => SVGSVGElement | undefined
  #displayProject: () => Project

  constructor(
    editor: Editor,
    workspace: () => HTMLDivElement | undefined,
    svg: () => SVGSVGElement | undefined,
    displayProject: () => Project,
  ) {
    this.#editor = editor
    this.#workspace = workspace
    this.#svg = svg
    this.#displayProject = displayProject
    this.nodeEditing = new NodeEditing(editor, displayProject, this.toProjectPoint)

    // Keys reach this tab's editor only: another tab's editor has its own target.
    $effect(() => {
      const target = editor.keyTarget
      const offKeyDown = on(target, 'keydown', (event) => this.#onKeyDown(event as KeyboardEvent))
      const offKeyUp = on(target, 'keyup', (event) => {
        if ((event as KeyboardEvent).code === 'Space') this.spacePressed = false
      })
      const offBlur = on(window, 'blur', () => {
        this.spacePressed = false
      })
      return () => {
        offKeyDown()
        offKeyUp()
        offBlur()
      }
    })

    // Ctrl/Cmd+Z and Backspace take back the last point of a draft (useKeyboardShortcuts).
    $effect(() => {
      const tool = editor.tool
      tool.removeDraftPoint = this.#removeDraftPoint
      return () => {
        if (tool.removeDraftPoint === this.#removeDraftPoint) tool.removeDraftPoint = () => false
      }
    })

    // A tool switch drops the drafts of the other tools.
    $effect(() => {
      const tool = this.#editor.tool.active
      if (tool !== 'polygon' && this.polygonPoints.length > 0) {
        this.polygonPoints = []
        this.polygonPointer = null
      }
      if (tool !== 'pen' && this.penAnchors.length > 0) {
        this.penAnchors = []
        this.penPointer = null
      }
      if (tool !== 'text' && this.textDraft && !this.textDraft.nodeId) this.textDraft = null
    })
  }

  get marquee(): BBox | null {
    return this.#marquee ?? this.nodeEditing.marquee
  }

  get cursorTool(): ToolName {
    return this.spacePressed ? 'hand' : this.#editor.tool.active
  }

  // Paths under the Node tool wear anchors instead of a selection box.
  selectionBBox = $derived.by(() => {
    const project = this.#displayProject()
    return unionBBoxes(
      this.#editor.selection.selectedIds
        .filter((id) => !this.nodeEditing.editedIds.has(id))
        .map((id) => getNodeWorldBBox(project, id)),
    )
  })

  toProjectPoint = (clientX: number, clientY: number): Vec2 => {
    const bounds = this.#svg()?.getBoundingClientRect()
    if (!bounds || bounds.width === 0 || bounds.height === 0) return { x: 0, y: 0 }
    const { width, height } = this.#editor.document.project
    return {
      x: ((clientX - bounds.left) / bounds.width) * width,
      y: ((clientY - bounds.top) / bounds.height) * height,
    }
  }

  #addAndSelect(node: Parameters<typeof AddNodeCommand>[0]): void {
    this.#editor.document.execute(AddNodeCommand(node))
    this.#editor.selection.select([node.id])
    this.#editor.tool.setTool('select')
  }

  /** Snapping is on (View › Snap) and not suspended by Ctrl/Cmd. */
  #snapping(event: CanvasPointerEvent): boolean {
    return this.#editor.view.snap && !event.ctrlKey && !event.metaKey
  }

  /** What the moving shapes snap to: every other visible shape and the artboard. */
  #snapTargets(moving: NodeId[]): SnapTargets {
    const project = this.#displayProject()
    const boxes = visibleLeafIds(project, true, new Set(moving)).map((id) =>
      getNodeWorldBBox(project, id),
    )
    return snapTargets(boxes, project.width, project.height)
  }

  #removeDraftPoint = (): boolean => {
    if (this.penAnchors.length > 0) {
      this.penAnchors = this.penAnchors.slice(0, -1)
      return true
    }
    if (this.polygonPoints.length > 0) {
      this.polygonPoints = this.polygonPoints.slice(0, -1)
      return true
    }
    return false
  }

  #finishPolygon(): void {
    const raw = this.polygonPoints
    const points =
      raw.length > 1 && distance(raw.at(-1)!, raw.at(-2)!) < 0.001 ? raw.slice(0, -1) : raw
    if (points.length >= 3) {
      const origin = points[0]
      this.#addAndSelect(
        createPolygon({
          points: points.map((point) => ({ x: point.x - origin.x, y: point.y - origin.y })),
          transform: { x: origin.x, y: origin.y },
          closed: true,
        }),
      )
    } else {
      this.#editor.tool.setTool('select')
    }
    this.polygonPoints = []
    this.polygonPointer = null
  }

  #finishPen(closed: boolean): void {
    const anchors = this.penAnchors
    if (anchors.length > 0) {
      const origin = anchors[0].point
      const style: Pick<PathNode, 'fill' | 'stroke'> = closed
        ? { fill: { kind: 'solid', color: '#4f8cff' }, stroke: null }
        : {
            fill: { kind: 'none' },
            stroke: {
              paint: { kind: 'solid', color: '#4f8cff' },
              width: 2,
              cap: 'round',
              join: 'round',
              dash: [],
              dashOffset: 0,
            },
          }
      this.#addAndSelect(
        createPath({
          d: penPath(anchors, closed),
          transform: { x: origin.x, y: origin.y },
          ...style,
        }),
      )
    } else {
      this.#editor.tool.setTool('select')
    }
    this.penAnchors = []
    this.penPointer = null
  }

  commitText(value: string): void {
    if (!this.textDraft) return
    const { nodeId } = this.textDraft
    if (nodeId) {
      // an edit in place: one undo step; an empty input keeps the old text
      this.textDraft = null
      const node = this.#editor.document.project.nodes[nodeId]
      if (node?.type !== 'text' || !value.trim() || value === node.text) return
      const command = SetNodePropsCommand([nodeId], { text: value })
      command.label = 'Edit text'
      this.#editor.document.execute(command)
      return
    }
    const text = value.trim() || 'Text'
    this.#addAndSelect(
      createText({ text, transform: { x: this.textDraft.point.x, y: this.textDraft.point.y } }),
    )
    this.textDraft = null
  }

  cancelText(): void {
    const editing = this.textDraft?.nodeId
    this.textDraft = null
    if (!editing) this.#editor.tool.setTool('select')
  }

  /**
   * A double-click on a text layer with the Select tool edits it in place
   * (docs/spec/svg-editor.md, Text). The click that starts the selection captures the
   * pointer, so the text is looked up by position.
   */
  #editTextAt(event: MouseEvent): boolean {
    if (this.#editor.tool.active !== 'select') return false
    const hit = document.elementFromPoint?.(event.clientX, event.clientY) ?? event.target
    const nodeId =
      hit instanceof Element ? hit.closest<SVGElement>('[data-node-id]')?.dataset.nodeId : undefined
    const project = this.#editor.document.project
    const node = nodeId ? project.nodes[nodeId] : undefined
    if (!nodeId || node?.type !== 'text' || !isEditableNode(project, nodeId)) return false
    event.preventDefault()
    const box = getNodeWorldBBox(this.#displayProject(), nodeId)
    const matrix = getNodeWorldMatrix(this.#displayProject(), nodeId)
    this.#editor.selection.select([nodeId])
    this.textDraft = {
      point: { x: box.x, y: box.y + box.height * 0.8 },
      value: node.text,
      nodeId,
      fontSize: node.fontSize * Math.hypot(matrix.a, matrix.b),
    }
    return true
  }

  setTextValue(value: string): void {
    if (this.textDraft) this.textDraft = { ...this.textDraft, value }
  }

  zoomAtViewportPoint(nextZoom: number, viewportX: number, viewportY: number): void {
    const workspace = this.#workspace()
    if (!workspace) return
    const { width, height } = this.#editor.document.project
    const { zoom, panX, panY } = this.#editor.viewport
    const clampedZoom = Math.min(8, Math.max(0.1, nextZoom))
    const oldOriginX = workspace.clientWidth / 2 - (width * zoom) / 2 + panX
    const oldOriginY = workspace.clientHeight / 2 - (height * zoom) / 2 + panY
    const documentX = (viewportX - oldOriginX) / zoom
    const documentY = (viewportY - oldOriginY) / zoom
    const newPanX =
      viewportX - documentX * clampedZoom - (workspace.clientWidth / 2 - (width * clampedZoom) / 2)
    const newPanY =
      viewportY -
      documentY * clampedZoom -
      (workspace.clientHeight / 2 - (height * clampedZoom) / 2)
    this.#editor.viewport.setViewport(clampedZoom, newPanX, newPanY)
  }

  /** The Bone tool starts a drag at the selected bone's tip when it is this close to it. */
  #boneStart(point: Vec2): Vec2 {
    const parentId = this.#editor.selection.selectedBoneId
    const tip = parentId ? boneTip(this.#editor.document.project, parentId) : null
    const snap = BONE_TIP_SNAP_PX / (this.#editor.viewport.zoom || 1)
    return tip && distance(point, tip) <= snap ? tip : point
  }

  /**
   * A press on a bone of the overlay (docs/spec/svg-bones.md, Editing: posing): the joint
   * moves the bone, the body and the tip turn it. With the Bone tool, the selected bone's
   * tip starts a child bone instead.
   */
  #beginBoneGesture(event: CanvasPointerEvent): boolean {
    if (!this.#editor.view.showBones) return false
    const target = event.target instanceof Element ? event.target.closest('[data-bone-id]') : null
    const boneId = target?.getAttribute('data-bone-id')
    const part = target?.getAttribute('data-bone-part') as BonePart | null
    if (!boneId || !part || !this.#editor.document.project.bones?.[boneId]) return false
    const selection = this.#editor.selection
    if (
      this.#editor.tool.active === 'bone' &&
      part === 'tip' &&
      selection.selectedBoneId === boneId
    )
      return false
    event.preventDefault()
    event.stopPropagation()
    selection.selectBone(boneId)
    event.currentTarget.setPointerCapture(event.pointerId)
    const kind = part === 'joint' ? 'bone-move' : 'bone-rotate'
    const mergeKey = nextMergeKey(kind)
    this.#gesture =
      kind === 'bone-move'
        ? { kind, pointerId: event.pointerId, boneId, mergeKey }
        : { kind, pointerId: event.pointerId, boneId, mergeKey }
    return true
  }

  #onKeyDown(event: KeyboardEvent): void {
    const editable = isEditableTarget(event.target)
    if (event.code === 'Space' && !editable) {
      event.preventDefault()
      this.spacePressed = true
      return
    }
    if (editable) return
    if (event.key === 'Enter' && this.polygonPoints.length > 0) {
      event.preventDefault()
      this.#finishPolygon()
    } else if ((event.key === 'Enter' || event.key === 'Escape') && this.penAnchors.length > 0) {
      event.preventDefault()
      event.stopImmediatePropagation()
      this.#finishPen(false)
    } else if (event.key === 'Escape' && this.polygonPoints.length > 0) {
      this.polygonPoints = []
      this.polygonPointer = null
      this.#editor.tool.setTool('select')
    }
  }

  onPointerDown = (event: CanvasPointerEvent): void => {
    const activeTool = this.#editor.tool.active
    const { zoom, panX, panY } = this.#editor.viewport
    const shouldPan = event.button === 1 || this.spacePressed || activeTool === 'hand'
    if (shouldPan) {
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      this.#gesture = {
        kind: 'pan',
        pointerId: event.pointerId,
        startClient: { x: event.clientX, y: event.clientY },
        startPan: { x: panX, y: panY },
      }
      this.isPanning = true
      return
    }
    if (event.button !== 0) return
    if (activeTool === 'node' && this.nodeEditing.onPointerDown(event)) return

    const start = this.toProjectPoint(event.clientX, event.clientY)
    if ((activeTool === 'select' || activeTool === 'bone') && this.#beginBoneGesture(event)) return
    if (activeTool === 'bone') {
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      const from = this.#boneStart(start)
      this.#gesture = { kind: 'bone-draw', pointerId: event.pointerId, start: from, current: from }
      this.boneDraft = { start: from, end: from }
      return
    }
    if (activeTool === 'rect' || activeTool === 'ellipse' || activeTool === 'line') {
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      this.#gesture = {
        kind: 'draw',
        pointerId: event.pointerId,
        tool: activeTool,
        start,
        current: start,
      }
      this.shapeDraft = { tool: activeTool, start, end: start }
      return
    }
    if (activeTool === 'polygon') {
      const points = this.polygonPoints
      if (points.length >= 3 && distance(start, points[0]) <= 8 / zoom) this.#finishPolygon()
      else this.polygonPoints = [...points, start]
      return
    }
    if (activeTool === 'pen') {
      const anchors = this.penAnchors
      if (anchors.length >= 2 && distance(start, anchors[0].point) <= 8 / zoom) {
        this.#finishPen(true)
        return
      }
      event.currentTarget.setPointerCapture(event.pointerId)
      this.#gesture = { kind: 'pen', pointerId: event.pointerId, start, current: start }
      this.penPointer = start
      return
    }
    if (activeTool === 'text') {
      event.preventDefault()
      this.textDraft = { point: start, value: 'Text' }
      return
    }
    if (activeTool !== 'select') return

    const displayProject = this.#displayProject()
    const currentProject = this.#editor.document.project
    const currentSelection = this.#editor.selection.selectedIds
    const target = event.target instanceof Element ? event.target : null
    const handle = target
      ?.closest('[data-transform-handle]')
      ?.getAttribute('data-transform-handle') as TransformHandle | null
    const selectionBox = unionBBoxes(
      currentSelection.map((id) => getNodeWorldBBox(displayProject, id)),
    )

    if (handle && selectionBox) {
      event.preventDefault()
      event.stopPropagation()
      event.currentTarget.setPointerCapture(event.pointerId)
      const nodes = snapshotsFor(displayProject, currentSelection)
      if (handle === 'rotate') {
        const pivot = {
          x: selectionBox.x + selectionBox.width / 2,
          y: selectionBox.y + selectionBox.height / 2,
        }
        this.#gesture = {
          kind: 'rotate',
          pointerId: event.pointerId,
          pivot,
          startAngle: Math.atan2(start.y - pivot.y, start.x - pivot.x),
          nodes,
          mergeKey: nextMergeKey('rotate'),
        }
      } else {
        this.#gesture = {
          kind: 'scale',
          pointerId: event.pointerId,
          bbox: selectionBox,
          handle,
          nodes,
          mergeKey: nextMergeKey('scale'),
          targets: null,
        }
      }
      return
    }

    const nodeElement = target?.closest<SVGGElement>('[data-node-id]')
    const nodeId = nodeElement?.dataset.nodeId
    if (nodeId && currentProject.nodes[nodeId]) {
      if (event.shiftKey && currentSelection.includes(nodeId)) {
        this.#editor.selection.select(currentSelection.filter((id) => id !== nodeId))
        return
      }
      const nextSelection = event.shiftKey
        ? [...new Set([...currentSelection, nodeId])]
        : currentSelection.includes(nodeId)
          ? currentSelection
          : [nodeId]
      this.#editor.selection.select(nextSelection)
      event.currentTarget.setPointerCapture(event.pointerId)
      const nodes = snapshotsFor(displayProject, nextSelection)
      this.#gesture = {
        kind: 'move',
        pointerId: event.pointerId,
        start,
        nodes,
        mergeKey: nextMergeKey('move'),
        box: unionBBoxes(nodes.map((snapshot) => getNodeWorldBBox(displayProject, snapshot.id))),
        duplicate: event.altKey,
        targets: null,
      }
      return
    }

    if (!event.shiftKey) this.#editor.selection.clear()
    event.currentTarget.setPointerCapture(event.pointerId)
    this.#gesture = {
      kind: 'marquee',
      pointerId: event.pointerId,
      start,
      current: start,
      additive: event.shiftKey,
    }
    this.#marquee = normalizedBox(start, start)
  }

  onPointerMove = (event: CanvasPointerEvent): void => {
    if (this.nodeEditing.onPointerMove(event)) return
    const current = this.#gesture
    // Between clicks the pen and polygon drafts follow the pointer with their next segment.
    if (!current) {
      const tool = this.#editor.tool.active
      if (tool === 'pen' && this.penAnchors.length > 0)
        this.penPointer = this.toProjectPoint(event.clientX, event.clientY)
      else if (tool === 'polygon' && this.polygonPoints.length > 0)
        this.polygonPointer = this.toProjectPoint(event.clientX, event.clientY)
      return
    }
    if (current.pointerId !== event.pointerId) return

    if (current.kind === 'pan') {
      this.#editor.viewport.setViewport(
        this.#editor.viewport.zoom,
        current.startPan.x + event.clientX - current.startClient.x,
        current.startPan.y + event.clientY - current.startClient.y,
      )
      return
    }

    const point = this.toProjectPoint(event.clientX, event.clientY)
    if (current.kind === 'marquee') {
      current.current = point
      this.#marquee = normalizedBox(current.start, point)
      return
    }
    if (current.kind === 'draw') {
      current.current = point
      this.shapeDraft = {
        tool: current.tool,
        start: current.start,
        end: constrainedEnd(current.tool, current.start, point, event.shiftKey),
      }
      return
    }
    if (current.kind === 'pen') {
      current.current = point
      this.penPointer = point
      return
    }
    if (current.kind === 'bone-draw') {
      current.current = point
      this.boneDraft = { start: current.start, end: point }
      return
    }
    if (current.kind === 'bone-rotate' || current.kind === 'bone-move') {
      // Alt in Design mode moves the bone alone; Shift turns in steps of 15°.
      const options = { carry: !event.altKey, mergeKey: current.mergeKey }
      if (current.kind === 'bone-move') moveBonePivot(this.#editor, current.boneId, point, options)
      else
        rotateBoneToward(this.#editor, current.boneId, point, {
          ...options,
          snapDegrees: event.shiftKey ? 15 : undefined,
        })
      return
    }

    const patches: Record<NodeId, NodePropsPatch> = {}
    const snapping = this.#snapping(event)
    const threshold = SNAP_PX / (this.#editor.viewport.zoom || 1)
    if (current.kind === 'move') {
      const worldDelta = { x: point.x - current.start.x, y: point.y - current.start.y }
      // Alt-drag: the copies appear once the pointer really moves, in place, and move;
      // the copy and the move share the move's undo step.
      if (current.duplicate) {
        if (Math.hypot(worldDelta.x, worldDelta.y) < threshold / 3) return
        current.duplicate = false
        duplicateSelection(this.#editor, { offset: 0, mergeKey: current.mergeKey })
        current.nodes = snapshotsFor(this.#displayProject(), this.#editor.selection.selectedIds)
      }
      // Shift keeps to the axis moved along most.
      const axis = !event.shiftKey
        ? null
        : Math.abs(worldDelta.x) >= Math.abs(worldDelta.y)
          ? 'x'
          : 'y'
      if (axis === 'x') worldDelta.y = 0
      if (axis === 'y') worldDelta.x = 0
      this.snapGuides = []
      if (snapping && current.box) {
        current.targets ??= this.#snapTargets(current.nodes.map((snapshot) => snapshot.id))
        const moved = {
          ...current.box,
          x: current.box.x + worldDelta.x,
          y: current.box.y + worldDelta.y,
        }
        const snap = snapBox(moved, current.targets, threshold, {
          x: axis !== 'y',
          y: axis !== 'x',
        })
        worldDelta.x += snap.dx
        worldDelta.y += snap.dy
        this.snapGuides = snap.guides
      }
      current.nodes.forEach((snapshot) => {
        const delta = parentVector(snapshot.parentInverse, worldDelta)
        patches[snapshot.id] = {
          transform: { x: snapshot.transform.x + delta.x, y: snapshot.transform.y + delta.y },
        }
      })
    } else if (current.kind === 'scale') {
      const { handle, bbox } = current
      const horizontal = handle.includes('w') || handle.includes('e')
      const vertical = handle.includes('n') || handle.includes('s')
      // The dragged edge follows the pointer: snap the pointer on the handle's axes.
      let edge = point
      if (snapping) {
        current.targets ??= this.#snapTargets(current.nodes.map((snapshot) => snapshot.id))
        const dx = horizontal ? snapOffset([point.x], current.targets.x, threshold) : null
        const dy = vertical ? snapOffset([point.y], current.targets.y, threshold) : null
        edge = { x: point.x + (dx ?? 0), y: point.y + (dy ?? 0) }
      }
      const factors = scaleFactors(handle, bbox, edge, event.shiftKey)
      const fixed = scaleFixedPoint(handle, bbox)
      this.snapGuides = snapping
        ? scaledEdgeGuides(handle, bbox, fixed, factors, current.targets!)
        : []
      current.nodes.forEach((snapshot) => {
        const anchorWorld = {
          x: fixed.x + (snapshot.anchorWorld.x - fixed.x) * factors.x,
          y: fixed.y + (snapshot.anchorWorld.y - fixed.y) * factors.y,
        }
        patches[snapshot.id] = {
          transform: {
            ...positionFromWorldAnchor(snapshot, anchorWorld),
            scaleX: snapshot.transform.scaleX * factors.x,
            scaleY: snapshot.transform.scaleY * factors.y,
          },
        }
      })
    } else {
      const angle = Math.atan2(point.y - current.pivot.y, point.x - current.pivot.x)
      const delta = ((angle - current.startAngle) * 180) / Math.PI
      const radians = (delta * Math.PI) / 180
      const cosine = Math.cos(radians)
      const sine = Math.sin(radians)
      current.nodes.forEach((snapshot) => {
        const dx = snapshot.anchorWorld.x - current.pivot.x
        const dy = snapshot.anchorWorld.y - current.pivot.y
        const anchorWorld = {
          x: current.pivot.x + dx * cosine - dy * sine,
          y: current.pivot.y + dx * sine + dy * cosine,
        }
        patches[snapshot.id] = {
          transform: {
            ...positionFromWorldAnchor(snapshot, anchorWorld),
            rotation: snapshot.transform.rotation + delta,
          },
        }
      })
    }

    const command = SetNodePropsCommand(Object.keys(patches), patches)
    command.mergeKey = current.mergeKey
    command.label =
      current.kind === 'move'
        ? 'Move selection'
        : current.kind === 'scale'
          ? 'Scale selection'
          : 'Rotate selection'
    this.#editor.document.execute(command)
  }

  /** Pointer up and pointer cancel both end the gesture. */
  onPointerUp = (event: CanvasPointerEvent): void => {
    if (this.nodeEditing.onPointerUp(event)) return
    const current = this.#gesture
    if (!current || current.pointerId !== event.pointerId) return

    if (current.kind === 'marquee') {
      const box = normalizedBox(current.start, current.current)
      const threshold = 2 / this.#editor.viewport.zoom
      const displayProject = this.#displayProject()
      const matches =
        box.width >= threshold || box.height >= threshold
          ? visibleLeafIds(displayProject).filter((id) =>
              boxesIntersect(box, getNodeWorldBBox(displayProject, id)),
            )
          : []
      this.#editor.selection.select(matches, current.additive)
      this.#marquee = null
    } else if (current.kind === 'draw') {
      const end = constrainedEnd(current.tool, current.start, current.current, event.shiftKey)
      if (current.tool === 'line') {
        this.#addAndSelect(
          createLine({
            transform: { x: current.start.x, y: current.start.y },
            x2: end.x - current.start.x,
            y2: end.y - current.start.y,
          }),
        )
      } else {
        const box = normalizedBox(current.start, end)
        if (current.tool === 'rect') {
          this.#addAndSelect(
            createRect({
              width: Math.max(1, box.width),
              height: Math.max(1, box.height),
              transform: { x: box.x, y: box.y },
            }),
          )
        } else {
          const rx = Math.max(0.5, box.width / 2)
          this.#addAndSelect(
            createEllipse({
              rx,
              // Shift makes a circle: the box's sides can differ by a rounding step
              ry: event.shiftKey ? rx : Math.max(0.5, box.height / 2),
              transform: { x: box.x + box.width / 2, y: box.y + box.height / 2 },
            }),
          )
        }
      }
      this.shapeDraft = null
    } else if (current.kind === 'pen') {
      const dragged = distance(current.start, current.current) >= 2 / this.#editor.viewport.zoom
      const delta = dragged
        ? { x: current.current.x - current.start.x, y: current.current.y - current.start.y }
        : { x: 0, y: 0 }
      this.penAnchors = [
        ...this.penAnchors,
        {
          point: current.start,
          in: { x: current.start.x - delta.x, y: current.start.y - delta.y },
          out: { x: current.start.x + delta.x, y: current.start.y + delta.y },
        },
      ]
      this.penPointer = null
    } else if (current.kind === 'bone-draw') {
      const dragged = distance(current.start, current.current) >= 2 / this.#editor.viewport.zoom
      addBoneByDrag(this.#editor, current.start, dragged ? current.current : current.start)
      this.#editor.view.setShowBones(true)
      this.boneDraft = null
    }
    if (current.kind === 'pan') this.isPanning = false
    if (this.snapGuides.length > 0) this.snapGuides = []
    this.#gesture = null
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId)
  }

  onDoubleClick = (event: MouseEvent): void => {
    if (this.#editor.tool.active === 'polygon' && this.polygonPoints.length >= 3) {
      event.preventDefault()
      this.#finishPolygon()
      return
    }
    if (this.#editTextAt(event)) return
    // Double-clicking a shape with the Select tool enters node editing on it.
    this.nodeEditing.onDoubleClick(event)
  }

  /** Ctrl/Cmd + wheel (and a trackpad pinch) zooms at the pointer; the wheel pans, Shift sideways. */
  // The canvas is a file drop zone: a picture is placed where it lands; any other file
  // goes on to the shell, which opens it (docs/spec/svg-editor.md, Place image).
  onDragOver = (event: DragEvent): void => {
    if (!event.dataTransfer?.types.includes('Files')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }

  onDrop = (event: DragEvent): void => {
    const file = pictureFileOf(event.dataTransfer?.files)
    if (!file) return
    event.preventDefault()
    void placeDomFile(this.#editor, file, this.toProjectPoint(event.clientX, event.clientY))
  }

  onWheel = (event: WheelEvent & { currentTarget: HTMLDivElement }): void => {
    event.preventDefault()
    const viewport = this.#editor.viewport
    if (event.ctrlKey || event.metaKey) {
      const bounds = event.currentTarget.getBoundingClientRect()
      const nextZoom = viewport.zoom * Math.exp(-event.deltaY * 0.002)
      this.zoomAtViewportPoint(nextZoom, event.clientX - bounds.left, event.clientY - bounds.top)
      return
    }
    // Line and page deltas (some mice) become pixels.
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1
    const sideways = event.shiftKey && event.deltaX === 0
    const dx = (sideways ? event.deltaY : event.deltaX) * unit
    const dy = (sideways ? 0 : event.deltaY) * unit
    viewport.setViewport(viewport.zoom, viewport.panX - dx, viewport.panY - dy)
  }

  /** A right-click on a shape selects it (unless it is selected already) and opens the layer menu. */
  onContextMenu = (event: MouseEvent): void => {
    if (this.penAnchors.length > 0 || this.polygonPoints.length > 0) {
      event.preventDefault()
      return
    }
    const target = event.target instanceof Element ? event.target : null
    const nodeId = target?.closest<SVGGElement>('[data-node-id]')?.dataset.nodeId
    if (!nodeId || !this.#editor.document.project.nodes[nodeId]) {
      this.contextMenu = null
      return
    }
    event.preventDefault()
    if (!this.#editor.selection.selectedIds.includes(nodeId))
      this.#editor.selection.select([nodeId])
    this.contextMenu = { x: event.clientX, y: event.clientY, nodeId }
  }
}
