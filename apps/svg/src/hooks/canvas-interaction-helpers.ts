// SPDX-License-Identifier: Apache-2.0
// Canvas interaction, part 1 (CanvasInteraction.svelte.ts): the gesture and draft types, the
// gesture merge keys, and the geometry helpers for selection, scaling and the pen tool.
import { applyMatrix, normalizedBox, type BBox } from '../model/geometry'
import { snapGuides, type SnapGuide, type SnapTargets } from '../model/snap'
import { isHandledShape, transformIsFree, type HandledShape } from '../model/handled-shape'
import type { BoneId, NodeId, Project, ShapeNode, TextNode, Transform, Vec2 } from '../model/types'
import type { TransformSnapshot } from '../store/move'
import type { TextEditBox } from './text-edit-box'

export type ScaleHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
export type TransformHandle = ScaleHandle | 'rotate'

export interface ShapeDraft {
  tool: 'rect' | 'ellipse' | 'line' | 'shape'
  start: Vec2
  end: Vec2
}

export interface PenAnchor {
  point: Vec2
  in: Vec2
  out: Vec2
}

export interface TextDraft {
  /** The baseline start of the input, in artboard units. */
  point: Vec2
  value: string
  /** Whether the box was typed into since it opened. */
  edited: boolean
  /** The text layer edited in place; a new text layer when absent. */
  nodeId?: NodeId
  /**
   * That layer as it was when the box opened: any change to it from outside (another
   * object in its place) ends the edit without committing.
   */
  layer?: TextNode
  /** Where the editing box draws the text (text-edit-box.ts). */
  box: TextEditBox
}

export type Gesture =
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
      /** A Shift-press on a selected layer: taken out of the selection on release unless dragged. */
      deselect?: NodeId
    }
  | {
      kind: 'scale'
      pointerId: number
      bbox: BBox
      handle: ScaleHandle
      nodes: TransformSnapshot[]
      mergeKey: string
      targets: SnapTargets | null
      /** a single rectangle or ellipse resized in its geometry, not scaled (Shape handles) */
      resize?: HandledShape
      /** gallery shapes drawn again at their new size (Design mode; shape-tool.ts) */
      shapes: ReadonlyMap<NodeId, ShapeNode>
      /** the last factors every shape allowed, held while none does */
      held?: Vec2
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
export interface BoneDraft {
  start: Vec2
  end: Vec2
}

/** Which part of a bone the overlay's hit areas name (`data-bone-part`). */
export type BonePart = 'body' | 'tip' | 'joint'

let gestureSequence = 0

export function nextMergeKey(kind: string): string {
  gestureSequence += 1
  return `canvas-${kind}-${gestureSequence}`
}

export function boxesIntersect(a: BBox, b: BBox): boolean {
  return (
    a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y
  )
}

export function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

export function constrainedEnd(
  tool: ShapeDraft['tool'],
  start: Vec2,
  end: Vec2,
  shift: boolean,
): Vec2 {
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
export function visibleLeafIds(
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

export function positionFromWorldAnchor(
  snapshot: TransformSnapshot,
  anchorWorld: Vec2,
): Pick<Transform, 'x' | 'y'> {
  const parentPoint = applyMatrix(snapshot.parentInverse, anchorWorld)
  return {
    x: parentPoint.x - snapshot.transform.anchorX,
    y: parentPoint.y - snapshot.transform.anchorY,
  }
}

/**
 * The single rectangle or ellipse a scale drag resizes in its geometry (docs/spec/svg-editor.md,
 * Shape handles): unskewed, its transform free of keys, bones and auto-key; else undefined.
 */
export function resizableShape(
  project: Project,
  nodes: readonly TransformSnapshot[],
  autoKey: boolean,
): HandledShape | undefined {
  const node = nodes.length === 1 ? project.nodes[nodes[0]!.id] : undefined
  return isHandledShape(node) &&
    (node.transform.skewX ?? 0) === 0 &&
    transformIsFree(node, project.tracks, autoKey)
    ? node
    : undefined
}

export function scaleFactors(
  handle: ScaleHandle,
  bbox: BBox,
  point: Vec2,
  proportional: boolean,
): Vec2 {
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

export function scaleFixedPoint(handle: ScaleHandle, bbox: BBox): Vec2 {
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
export function scaledEdgeGuides(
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
