// SPDX-License-Identifier: Apache-2.0
import { on } from 'svelte/events'
import { createEllipse, createLine, createPath, createRect, createText } from '../model/factories'
import {
  applyMatrix,
  getNodeWorldBBox,
  getNodeWorldMatrix,
  normalizedBox,
  parentIndex,
  unionBBoxes,
  type BBox,
} from '../model/geometry'
import {
  SNAP_PX,
  snapBox,
  snapGuides,
  snapOffset,
  snapTargets,
  type SnapGuide,
  type SnapTargets,
} from '../model/snap'
import type { NodeId, PathNode, Project, TextNode, Vec2 } from '../model/types'
import { boneTip } from '../bones/edit'
import {
  addBoneByDrag,
  BONE_TIP_SNAP_PX,
  moveBonePivot,
  rotateBoneToward,
} from '../store/bone-actions'
import { byNode, forAll, SetNodePropsCommand, type NodePropsPatch } from '../store/commands'
import { duplicateSelection } from '../store/editor-actions'
import { movePatches, transformSnapshots } from '../store/move'
import { inOpenList, ZOOM_STEP } from './useKeyboardShortcuts.svelte'
import type { Editor, ToolName } from '../store/editor.svelte'
import { isEditableNode } from '../store/node-edit-actions'
import { pictureFileOf, placeDomFile } from '../store/place-image'
import { AddNodeCommand } from '../store/structure-commands'
import { isEditableTarget } from '@gladoffice/ui/editable-target'
import { NodeEditing, type CanvasPointerEvent } from './NodeEditing.svelte'
import {
  type TransformHandle,
  type ShapeDraft,
  type PenAnchor,
  type TextDraft,
  type Gesture,
  type BoneDraft,
  type BonePart,
  nextMergeKey,
  boxesIntersect,
  distance,
  constrainedEnd,
  visibleLeafIds,
  positionFromWorldAnchor,
  scaleFactors,
  scaleFixedPoint,
  scaledEdgeGuides,
  penPath,
  resizableShape,
} from './canvas-interaction-helpers'
import { resizeShapePatch } from '../model/handled-shape'
import { overlayHandle, ShapeHandles } from './ShapeHandles.svelte'
import { drawnShape, gestureFactors, resizedShapePatch, shapeSnapshots } from './shape-tool'
import { measureTextEditBox, textEditBoxFor } from './text-edit-box'
export { penPath } from './canvas-interaction-helpers'
export type { ScaleHandle } from './canvas-interaction-helpers'

/**
 * Pointer, wheel and keyboard interaction of the canvas: selection, transform
 * handles, panning, zoom and the drawing tools. The Node tool's gestures are
 * delegated to `NodeEditing`.
 */
export class CanvasInteraction {
  shapeDraft = $state.raw<ShapeDraft | null>(null)
  penAnchors = $state.raw<PenAnchor[]>([])
  penPointer = $state.raw<Vec2 | null>(null)
  textDraft = $state.raw<TextDraft | null>(null)
  boneDraft = $state.raw<BoneDraft | null>(null)
  /** The layer menu opened by a right-click on a shape, at the pointer. */
  contextMenu = $state.raw<{ x: number; y: number; nodeId: NodeId } | null>(null)
  spacePressed = $state(false)
  isPanning = $state(false)
  /** A rotate handle drag is on: the viewport wears the rotate cursor. */
  isRotating = $state(false)
  readonly nodeEditing: NodeEditing
  /** A single rectangle's or ellipse's own handles (docs/spec/svg-editor.md, Shape handles). */
  readonly shapeHandles: ShapeHandles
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
    this.shapeHandles = new ShapeHandles(
      editor,
      displayProject,
      this.toProjectPoint,
      this.#snapPoint,
    )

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

  // Paths under the Node tool wear anchors instead of a selection box, a rectangle or
  // ellipse its own handles.
  selectionBBox = $derived.by(() => {
    const project = this.#displayProject()
    const shape = this.shapeHandles.hidesSelectionBox
    return unionBBoxes(
      this.#editor.selection.selectedIds
        .filter((id) => !this.nodeEditing.editedIds.has(id) && id !== shape)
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
    // one parent index for all the boxes: a search per box is quadratic in a large drawing
    const parents = parentIndex(project)
    const boxes = visibleLeafIds(project, true, new Set(moving)).map((id) =>
      getNodeWorldBBox(project, id, parents),
    )
    return snapTargets(boxes, project.width, project.height)
  }

  /** The event landed on the canvas (the viewport or the artboard), not on a control over it. */
  #onCanvasSurface(event: Event): boolean {
    const target = event.target instanceof Node ? event.target : null
    return target === this.#workspace() || !!(target && this.#svg()?.contains(target))
  }

  /** The targets of the shape-handle drag in progress (cleared when it ends). */
  #pointTargets: { nodeId: NodeId; targets: SnapTargets } | null = null

  /** A dragged corner snaps on each axis, as a resized edge does, and shows its guides. */
  #snapPoint = (point: Vec2, nodeId: NodeId, event: CanvasPointerEvent): Vec2 => {
    if (!this.#snapping(event)) {
      this.snapGuides = []
      return point
    }
    if (this.#pointTargets?.nodeId !== nodeId)
      this.#pointTargets = { nodeId, targets: this.#snapTargets([nodeId]) }
    const { targets } = this.#pointTargets
    const threshold = SNAP_PX / (this.#editor.viewport.zoom || 1)
    const snapped = {
      x: point.x + (snapOffset([point.x], targets.x, threshold) ?? 0),
      y: point.y + (snapOffset([point.y], targets.y, threshold) ?? 0),
    }
    const guides = snapGuides({ ...snapped, width: 0, height: 0 }, targets)
    // a point's box repeats its edges: one guide each
    this.snapGuides = guides.filter(
      (guide, index) =>
        guides.findIndex(
          (other) => other.axis === guide.axis && other.position === guide.position,
        ) === index,
    )
    return snapped
  }

  #removeDraftPoint = (): boolean => {
    if (this.penAnchors.length > 0) {
      this.penAnchors = this.penAnchors.slice(0, -1)
      return true
    }
    return false
  }

  /** Ends the pen draft; with fewer than two points nothing is added
   *  (docs/spec/svg-editor.md, Pen). */
  #finishPen(closed: boolean): void {
    const anchors = this.penAnchors
    if (anchors.length >= 2) {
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
      // an edit in place: one undo step; an empty input keeps the old text, and a box left
      // untouched commits nothing (an undo or an agent's edit meanwhile stays)
      const { edited, layer } = this.textDraft
      this.textDraft = null
      if (!edited || !this.isEditingLayerIntact(nodeId, layer)) return
      const node = this.#editor.document.project.nodes[nodeId]
      if (node?.type !== 'text' || !value.trim() || value === node.text) return
      const command = SetNodePropsCommand([nodeId], forAll({ text: value }))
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
   * Whether the layer edited in place is still the one the box opened on, and editable: not
   * replaced, changed, hidden, locked or removed from outside (docs/spec/svg-editor.md, Text).
   */
  isEditingLayerIntact(nodeId: NodeId, layer: TextNode | undefined): boolean {
    const project = this.#editor.document.project
    return project.nodes[nodeId] === layer && isEditableNode(project, nodeId)
  }

  /**
   * The edited layer changed from outside (undo, redo, an agent, the layer deleted,
   * another document): the edit ends without committing and the canvas takes the focus.
   */
  endTextFromOutside(): void {
    this.textDraft = null
    this.#workspace()?.focus({ preventScroll: true })
  }

  /**
   * A double-click on a text layer with the Select tool edits it in place
   * (docs/spec/svg-editor.md, Text). The click that starts the selection captures the
   * pointer, so the text is looked up by position, through the selection's handles only (a
   * small text's handles cover it once the first click selects it).
   */
  #editTextAt(event: MouseEvent): boolean {
    if (this.#editor.tool.active !== 'select') return false
    const hits = document.elementsFromPoint?.(event.clientX, event.clientY) ?? [
      document.elementFromPoint?.(event.clientX, event.clientY) ?? event.target,
    ]
    const top = hits.find((hit) => !(hit instanceof Element && hit.closest('.selection-overlay')))
    const layer = top instanceof Element ? top.closest<SVGElement>('[data-node-id]') : null
    const nodeId = layer?.dataset.nodeId
    const project = this.#editor.document.project
    const node = nodeId ? project.nodes[nodeId] : undefined
    if (!nodeId || node?.type !== 'text' || !isEditableNode(project, nodeId)) return false
    event.preventDefault()
    const drawn = this.#displayProject().nodes[nodeId]
    const shown = drawn?.type === 'text' ? drawn : node
    const matrix = getNodeWorldMatrix(this.#displayProject(), nodeId)
    const element = layer?.querySelector('text')
    this.#editor.selection.select([nodeId])
    this.textDraft = {
      point: { x: matrix.e, y: matrix.f },
      value: node.text,
      layer: node,
      edited: false,
      nodeId,
      // the drawn text as the canvas shows it (docs/spec/svg-editor.md, Text)
      box: element ? measureTextEditBox(element, shown, matrix) : textEditBoxFor(shown, matrix),
    }
    return true
  }

  setTextValue(value: string): void {
    if (this.textDraft) this.textDraft = { ...this.textDraft, value, edited: true }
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
    const editable = isEditableTarget(event.target) || inOpenList(event.target)
    if (event.code === 'Space' && !editable) {
      event.preventDefault()
      this.spacePressed = true
      return
    }
    if (editable) return
    if ((event.key === 'Enter' || event.key === 'Escape') && this.penAnchors.length > 0) {
      event.preventDefault()
      event.stopImmediatePropagation()
      this.#finishPen(false)
    } else if (event.key === 'Escape' || event.key === 'Enter') {
      // an empty Pen draft goes back to Select too (docs/spec/svg-editor.md, Pen)
      if (this.#editor.tool.active === 'pen') this.#editor.tool.setTool('select')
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
    // the Zoom tool: one step about the pointer; Alt, or the Zoom out mode, zooms out
    // (docs/spec/svg-editor.md, Zoom)
    if (activeTool === 'zoom') {
      event.preventDefault()
      const bounds = event.currentTarget.getBoundingClientRect()
      const out = event.altKey !== this.#editor.tool.zoomOut
      this.zoomAtViewportPoint(
        zoom * (out ? 1 / ZOOM_STEP : ZOOM_STEP),
        event.clientX - bounds.left,
        event.clientY - bounds.top,
      )
      return
    }
    if (this.shapeHandles.onPointerDown(event)) return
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
    if (
      activeTool === 'rect' ||
      activeTool === 'ellipse' ||
      activeTool === 'line' ||
      (activeTool === 'shape' && this.#editor.tool.shapeId)
    ) {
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
      // the box draws the new text where it will be: its baseline starts at the click
      this.textDraft = {
        point: start,
        value: 'Text',
        edited: false,
        box: textEditBoxFor(createText(), { a: 1, b: 0, c: 0, d: 1, e: start.x, f: start.y }),
      }
      return
    }
    if (activeTool !== 'select') return

    const displayProject = this.#displayProject()
    const currentProject = this.#editor.document.project
    const currentSelection = this.#editor.selection.selectedIds
    const target = event.target instanceof Element ? event.target : null
    const handle = overlayHandle(target, 'data-transform-handle') as TransformHandle | null
    const selectionBox = unionBBoxes(
      currentSelection.map((id) => getNodeWorldBBox(displayProject, id)),
    )

    if (handle && selectionBox) {
      event.preventDefault()
      event.stopPropagation()
      event.currentTarget.setPointerCapture(event.pointerId)
      const nodes = transformSnapshots(displayProject, currentSelection)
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
        this.isRotating = true
      } else {
        const resize = resizableShape(displayProject, nodes, this.#editor.timeline.autoKey)
        this.#gesture = {
          kind: 'scale',
          pointerId: event.pointerId,
          bbox: selectionBox,
          handle,
          nodes,
          mergeKey: nextMergeKey('scale'),
          targets: null,
          ...(resize ? { resize } : {}),
          // in Animate mode a resize keys the scale, as any layer's
          shapes:
            this.#editor.mode.mode === 'design'
              ? shapeSnapshots(
                  displayProject,
                  nodes.map((snapshot) => snapshot.id),
                )
              : new Map(),
        }
      }
      return
    }

    const nodeElement = target?.closest<SVGGElement>('[data-node-id]')
    const nodeId = nodeElement?.dataset.nodeId
    if (nodeId && currentProject.nodes[nodeId]) {
      // Shift on a selected layer: a drag moves the selection along one axis; a click
      // without a drag takes the layer out of it (on release)
      const deselect = event.shiftKey && currentSelection.includes(nodeId) ? nodeId : undefined
      const nextSelection = event.shiftKey
        ? [...new Set([...currentSelection, nodeId])]
        : currentSelection.includes(nodeId)
          ? currentSelection
          : [nodeId]
      this.#editor.selection.select(nextSelection)
      event.currentTarget.setPointerCapture(event.pointerId)
      const nodes = transformSnapshots(displayProject, nextSelection)
      this.#gesture = {
        kind: 'move',
        pointerId: event.pointerId,
        start,
        nodes,
        mergeKey: nextMergeKey('move'),
        box: unionBBoxes(nodes.map((snapshot) => getNodeWorldBBox(displayProject, snapshot.id))),
        duplicate: event.altKey,
        targets: null,
        ...(deselect ? { deselect } : {}),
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
    if (this.shapeHandles.onPointerMove(event)) return
    if (this.nodeEditing.onPointerMove(event)) return
    const current = this.#gesture
    // Between clicks the pen draft follows the pointer with its next segment.
    if (!current) {
      if (this.#editor.tool.active === 'pen' && this.penAnchors.length > 0)
        this.penPointer = this.toProjectPoint(event.clientX, event.clientY)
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

    // no prototype: a layer id such as __proto__ or constructor is an ordinary key
    const patches: Record<NodeId, NodePropsPatch> = Object.create(null)
    const snapping = this.#snapping(event)
    const threshold = SNAP_PX / (this.#editor.viewport.zoom || 1)
    if (current.kind === 'move') {
      const worldDelta = { x: point.x - current.start.x, y: point.y - current.start.y }
      // a Shift-click on a selected layer becomes a move only once the pointer really moves
      if (current.deselect) {
        if (Math.hypot(worldDelta.x, worldDelta.y) < threshold / 3) return
        delete current.deselect
      }
      // Alt-drag: the copies appear once the pointer really moves, in place, and move;
      // the copy and the move share the move's undo step.
      if (current.duplicate) {
        if (Math.hypot(worldDelta.x, worldDelta.y) < threshold / 3) return
        current.duplicate = false
        duplicateSelection(this.#editor, { offset: 0, mergeKey: current.mergeKey })
        current.nodes = transformSnapshots(
          this.#displayProject(),
          this.#editor.selection.selectedIds,
        )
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
      Object.assign(patches, movePatches(current.nodes, worldDelta))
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
      // one factor per axis that every shape allows; none fits: hold at the last that did
      const fitted = gestureFactors(
        current.shapes.values(),
        scaleFactors(handle, bbox, edge, event.shiftKey),
        event.shiftKey,
      )
      const x = fitted.x ?? current.held?.x
      const y = fitted.y ?? current.held?.y
      if (x === undefined || y === undefined) return
      const factors = { x, y }
      current.held = factors
      const fixed = scaleFixedPoint(handle, bbox)
      this.snapGuides = snapping
        ? scaledEdgeGuides(handle, bbox, fixed, factors, current.targets!)
        : []
      current.nodes.forEach((snapshot) => {
        const shape = current.shapes.get(snapshot.id)
        const anchorWorld = {
          x: fixed.x + (snapshot.anchorWorld.x - fixed.x) * factors.x,
          y: fixed.y + (snapshot.anchorWorld.y - fixed.y) * factors.y,
        }
        // a single rectangle or ellipse changes its geometry (Shape handles)
        const resized =
          current.resize &&
          resizeShapePatch(
            current.resize,
            factors,
            applyMatrix(snapshot.parentInverse, anchorWorld),
          )
        if (resized) {
          patches[snapshot.id] = resized
          return
        }
        const transform = {
          ...positionFromWorldAnchor(snapshot, anchorWorld),
          scaleX: snapshot.transform.scaleX * factors.x,
          scaleY: snapshot.transform.scaleY * factors.y,
        }
        // a gallery shape draws its outline again at the new size (Basic shapes)
        patches[snapshot.id] = shape
          ? resizedShapePatch(shape, { ...shape.transform, ...transform })
          : { transform }
      })
    } else {
      const angle = Math.atan2(point.y - current.pivot.y, point.x - current.pivot.x)
      const free = ((angle - current.startAngle) * 180) / Math.PI
      // Ctrl (⌘ on a Mac) turns in 15° steps, as in Inkscape (svg-editor.md, Rotate handle)
      const delta = event.ctrlKey || event.metaKey ? Math.round(free / 15) * 15 : free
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

    const command = SetNodePropsCommand(Object.keys(patches), byNode(patches))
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
    if (this.shapeHandles.onPointerUp(event)) {
      this.#pointTargets = null
      this.snapGuides = []
      return
    }
    if (this.nodeEditing.onPointerUp(event)) return
    const current = this.#gesture
    // a second pointer may have taken over a rotate: its cursor goes with it
    if (current?.kind !== 'rotate') this.isRotating = false
    if (!current || current.pointerId !== event.pointerId) return
    // Ctrl pressed after the last move still snaps the turn (svg-editor.md, Rotate handle)
    if (current.kind === 'rotate') this.onPointerMove(event)

    if (current.kind === 'move' && current.deselect) {
      const id = current.deselect
      this.#editor.selection.select(
        this.#editor.selection.selectedIds.filter((selected) => selected !== id),
      )
    } else if (current.kind === 'marquee') {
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
      const { shapeId } = this.#editor.tool
      if (current.tool === 'shape') {
        const node = shapeId && drawnShape(shapeId, current.start, end, this.#editor.viewport.zoom)
        if (node) this.#addAndSelect(node)
      } else if (current.tool === 'line') {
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
    if (current.kind === 'rotate') this.isRotating = false
    if (this.snapGuides.length > 0) this.snapGuides = []
    this.#gesture = null
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId)
  }

  onDoubleClick = (event: MouseEvent): void => {
    // The Pen: the double-click's two clicks placed its point twice; the second goes, and
    // with two points placed before it the shape closes (docs/spec/svg-editor.md, Pen). Only
    // a double-click on the canvas itself counts, not one on the controls over it.
    if (this.#editor.tool.active === 'pen' && this.penAnchors.length > 0) {
      if (!this.#onCanvasSurface(event)) return
      event.preventDefault()
      if (this.penAnchors.length >= 2) this.penAnchors = this.penAnchors.slice(0, -1)
      if (this.penAnchors.length >= 3) this.#finishPen(true)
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
    if (this.penAnchors.length > 0) {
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
