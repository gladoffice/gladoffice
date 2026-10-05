import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  RefObject,
  WheelEvent as ReactWheelEvent,
} from 'react'
import type { ScaleHandle, TransformHandle } from '../components/CanvasStage/SelectionOverlay'
import { createEllipse, createLine, createPath, createPolygon, createRect, createText } from '../model/factories'
import {
  applyMatrix,
  findParentId,
  getNodeParentWorldMatrix,
  getNodeWorldBBox,
  getNodeWorldMatrix,
  invertMatrix,
  unionBBoxes,
} from '../model/geometry'
import type { BBox, Matrix } from '../model/geometry'
import type { NodeId, PathNode, Project, Transform, Vec2 } from '../model/types'
import { SetNodePropsCommand } from '../store/commands'
import type { NodePropsPatch } from '../store/commands'
import { useDocumentStore } from '../store/document'
import { useSelectionStore } from '../store/selection'
import { AddNodeCommand } from '../store/structure-commands'
import { useToolStore } from '../store/tool'
import type { ToolName } from '../store/tool'
import { useViewportStore } from '../store/viewport'
import { useNodeEditing } from './useNodeEditing'

interface Marquee extends BBox {}

interface TransformSnapshot {
  id: NodeId
  transform: Transform
  parentInverse: Matrix
  anchorWorld: Vec2
}

export interface ShapeDraft {
  tool: 'rect' | 'ellipse' | 'line'
  start: Vec2
  end: Vec2
}

export interface PenAnchor {
  point: Vec2
  in: Vec2
  out: Vec2
}

export interface TextDraft {
  point: Vec2
  value: string
}

type Gesture =
  | { kind: 'pan'; pointerId: number; startClient: Vec2; startPan: Vec2 }
  | { kind: 'marquee'; pointerId: number; start: Vec2; current: Vec2; additive: boolean }
  | { kind: 'move'; pointerId: number; start: Vec2; nodes: TransformSnapshot[]; mergeKey: string }
  | { kind: 'scale'; pointerId: number; bbox: BBox; handle: ScaleHandle; nodes: TransformSnapshot[]; mergeKey: string }
  | { kind: 'rotate'; pointerId: number; pivot: Vec2; startAngle: number; nodes: TransformSnapshot[]; mergeKey: string }
  | { kind: 'draw'; pointerId: number; tool: ShapeDraft['tool']; start: Vec2; current: Vec2 }
  | { kind: 'pen'; pointerId: number; start: Vec2; current: Vec2 }

let gestureSequence = 0

function nextMergeKey(kind: string): string {
  gestureSequence += 1
  return `canvas-${kind}-${gestureSequence}`
}

function normalizedBox(start: Vec2, end: Vec2): BBox {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
  }
}

function boxesIntersect(a: BBox, b: BBox): boolean {
  return a.x <= b.x + b.width
    && a.x + a.width >= b.x
    && a.y <= b.y + b.height
    && a.y + a.height >= b.y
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

function visibleUnlockedLeafIds(project: Project): NodeId[] {
  const result: NodeId[] = []
  const visit = (id: NodeId, hidden: boolean, locked: boolean, ancestors: Set<NodeId>) => {
    const node = project.nodes[id]
    if (!node || ancestors.has(id)) return
    const nextHidden = hidden || !node.visible
    const nextLocked = locked || node.locked
    if (nextHidden || nextLocked) return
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
    return [{
      id,
      transform: { ...node.transform },
      parentInverse,
      anchorWorld: applyMatrix(getNodeWorldMatrix(project, id), {
        x: node.transform.anchorX,
        y: node.transform.anchorY,
      }),
    }]
  })
}

function parentVector(inverse: Matrix, delta: Vec2): Vec2 {
  const origin = applyMatrix(inverse, { x: 0, y: 0 })
  const point = applyMatrix(inverse, delta)
  return { x: point.x - origin.x, y: point.y - origin.y }
}

function positionFromWorldAnchor(snapshot: TransformSnapshot, anchorWorld: Vec2): Pick<Transform, 'x' | 'y'> {
  const parentPoint = applyMatrix(snapshot.parentInverse, anchorWorld)
  return {
    x: parentPoint.x - snapshot.transform.anchorX,
    y: parentPoint.y - snapshot.transform.anchorY,
  }
}

function scaleFactors(handle: ScaleHandle, bbox: BBox, point: Vec2, proportional: boolean): Vec2 {
  const horizontal = handle.includes('w') ? -1 : handle.includes('e') ? 1 : 0
  const vertical = handle.includes('n') ? -1 : handle.includes('s') ? 1 : 0
  const fixedX = horizontal < 0 ? bbox.x + bbox.width : horizontal > 0 ? bbox.x : bbox.x + bbox.width / 2
  const fixedY = vertical < 0 ? bbox.y + bbox.height : vertical > 0 ? bbox.y : bbox.y + bbox.height / 2
  const startX = horizontal < 0 ? bbox.x : horizontal > 0 ? bbox.x + bbox.width : fixedX
  const startY = vertical < 0 ? bbox.y : vertical > 0 ? bbox.y + bbox.height : fixedY
  let x = horizontal === 0 || bbox.width === 0 ? 1 : (point.x - fixedX) / (startX - fixedX)
  let y = vertical === 0 || bbox.height === 0 ? 1 : (point.y - fixedY) / (startY - fixedY)
  x = Math.max(0.02, x)
  y = Math.max(0.02, y)

  if (proportional) {
    const factor = horizontal === 0
      ? y
      : vertical === 0
        ? x
        : Math.abs(x - 1) >= Math.abs(y - 1) ? x : y
    x = factor
    y = factor
  }
  return { x, y }
}

function scaleFixedPoint(handle: ScaleHandle, bbox: BBox): Vec2 {
  return {
    x: handle.includes('w') ? bbox.x + bbox.width : handle.includes('e') ? bbox.x : bbox.x + bbox.width / 2,
    y: handle.includes('n') ? bbox.y + bbox.height : handle.includes('s') ? bbox.y : bbox.y + bbox.height / 2,
  }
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

export function useCanvasInteraction(
  workspaceRef: RefObject<HTMLDivElement | null>,
  svgRef: RefObject<SVGSVGElement | null>,
  displayProject: Project,
) {
  const project = useDocumentStore((state) => state.project)
  const selectedIds = useSelectionStore((state) => state.selectedIds)
  const zoom = useViewportStore((state) => state.zoom)
  const panX = useViewportStore((state) => state.panX)
  const panY = useViewportStore((state) => state.panY)
  const activeTool = useToolStore((state) => state.active)
  const gesture = useRef<Gesture | null>(null)
  const polygonRef = useRef<Vec2[]>([])
  const penRef = useRef<PenAnchor[]>([])
  const [marquee, setMarquee] = useState<Marquee | null>(null)
  const [shapeDraft, setShapeDraft] = useState<ShapeDraft | null>(null)
  const [polygonPoints, setPolygonPoints] = useState<Vec2[]>([])
  const [penAnchors, setPenAnchors] = useState<PenAnchor[]>([])
  const [penPointer, setPenPointer] = useState<Vec2 | null>(null)
  const [textDraft, setTextDraft] = useState<TextDraft | null>(null)
  const [spacePressed, setSpacePressed] = useState(false)
  const [isPanning, setIsPanning] = useState(false)

  const setPolygon = useCallback((points: Vec2[]) => {
    polygonRef.current = points
    setPolygonPoints(points)
  }, [])
  const setPen = useCallback((anchors: PenAnchor[]) => {
    penRef.current = anchors
    setPenAnchors(anchors)
  }, [])

  const toProjectPoint = useCallback((clientX: number, clientY: number): Vec2 => {
    const bounds = svgRef.current?.getBoundingClientRect()
    if (!bounds || bounds.width === 0 || bounds.height === 0) return { x: 0, y: 0 }
    return {
      x: ((clientX - bounds.left) / bounds.width) * project.width,
      y: ((clientY - bounds.top) / bounds.height) * project.height,
    }
  }, [project.height, project.width, svgRef])

  const nodeEditing = useNodeEditing(displayProject, toProjectPoint, zoom)

  const addAndSelect = useCallback((node: Parameters<typeof AddNodeCommand>[0]) => {
    useDocumentStore.getState().execute(AddNodeCommand(node))
    useSelectionStore.getState().select([node.id])
    useToolStore.getState().setTool('select')
  }, [])

  const finishPolygon = useCallback(() => {
    const raw = polygonRef.current
    const points = raw.length > 1 && distance(raw.at(-1)!, raw.at(-2)!) < 0.001 ? raw.slice(0, -1) : raw
    if (points.length >= 3) {
      const origin = points[0]
      addAndSelect(createPolygon({
        points: points.map((point) => ({ x: point.x - origin.x, y: point.y - origin.y })),
        transform: { x: origin.x, y: origin.y },
        closed: true,
      }))
    } else {
      useToolStore.getState().setTool('select')
    }
    setPolygon([])
  }, [addAndSelect, setPolygon])

  const finishPen = useCallback((closed: boolean) => {
    const anchors = penRef.current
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
      addAndSelect(createPath({
        d: penPath(anchors, closed),
        transform: { x: origin.x, y: origin.y },
        ...style,
      }))
    } else {
      useToolStore.getState().setTool('select')
    }
    setPen([])
    setPenPointer(null)
  }, [addAndSelect, setPen])

  const commitText = useCallback((value: string) => {
    if (!textDraft) return
    const text = value.trim() || 'Text'
    addAndSelect(createText({ text, transform: { x: textDraft.point.x, y: textDraft.point.y } }))
    setTextDraft(null)
  }, [addAndSelect, textDraft])

  const cancelText = useCallback(() => {
    setTextDraft(null)
    useToolStore.getState().setTool('select')
  }, [])

  const zoomAtViewportPoint = useCallback((nextZoom: number, viewportX: number, viewportY: number) => {
    const workspace = workspaceRef.current
    if (!workspace) return
    const clampedZoom = Math.min(8, Math.max(0.1, nextZoom))
    const oldOriginX = workspace.clientWidth / 2 - (project.width * zoom) / 2 + panX
    const oldOriginY = workspace.clientHeight / 2 - (project.height * zoom) / 2 + panY
    const documentX = (viewportX - oldOriginX) / zoom
    const documentY = (viewportY - oldOriginY) / zoom
    const newPanX = viewportX - documentX * clampedZoom - (workspace.clientWidth / 2 - (project.width * clampedZoom) / 2)
    const newPanY = viewportY - documentY * clampedZoom - (workspace.clientHeight / 2 - (project.height * clampedZoom) / 2)
    useViewportStore.getState().setViewport(clampedZoom, newPanX, newPanY)
  }, [panX, panY, project.height, project.width, workspaceRef, zoom])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const editable = event.target instanceof HTMLInputElement
        || event.target instanceof HTMLTextAreaElement
        || event.target instanceof HTMLSelectElement
        || (event.target instanceof HTMLElement && event.target.isContentEditable)
      if (event.code === 'Space' && !editable) {
        event.preventDefault()
        setSpacePressed(true)
        return
      }
      if (editable) return
      if (event.key === 'Enter' && polygonRef.current.length > 0) {
        event.preventDefault()
        finishPolygon()
      } else if ((event.key === 'Enter' || event.key === 'Escape') && penRef.current.length > 0) {
        event.preventDefault()
        event.stopImmediatePropagation()
        finishPen(false)
      } else if (event.key === 'Escape' && polygonRef.current.length > 0) {
        setPolygon([])
        useToolStore.getState().setTool('select')
      }
    }
    const releaseSpace = (event: KeyboardEvent) => {
      if (event.code === 'Space') setSpacePressed(false)
    }
    const releaseOnBlur = () => setSpacePressed(false)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', releaseSpace)
    window.addEventListener('blur', releaseOnBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', releaseSpace)
      window.removeEventListener('blur', releaseOnBlur)
    }
  }, [finishPen, finishPolygon, setPolygon])

  useEffect(() => {
    if (activeTool !== 'polygon' && polygonRef.current.length > 0) setPolygon([])
    if (activeTool !== 'pen' && penRef.current.length > 0) {
      setPen([])
      setPenPointer(null)
    }
    if (activeTool !== 'text' && textDraft) setTextDraft(null)
  }, [activeTool, setPen, setPolygon, textDraft])

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const shouldPan = event.button === 1 || spacePressed || activeTool === 'hand'
    if (shouldPan) {
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      gesture.current = {
        kind: 'pan',
        pointerId: event.pointerId,
        startClient: { x: event.clientX, y: event.clientY },
        startPan: { x: panX, y: panY },
      }
      setIsPanning(true)
      return
    }
    if (event.button !== 0) return
    if (activeTool === 'node' && nodeEditing.onPointerDown(event)) return

    const start = toProjectPoint(event.clientX, event.clientY)
    if (activeTool === 'rect' || activeTool === 'ellipse' || activeTool === 'line') {
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      gesture.current = { kind: 'draw', pointerId: event.pointerId, tool: activeTool, start, current: start }
      setShapeDraft({ tool: activeTool, start, end: start })
      return
    }
    if (activeTool === 'polygon') {
      const points = polygonRef.current
      if (points.length >= 3 && distance(start, points[0]) <= 8 / zoom) finishPolygon()
      else setPolygon([...points, start])
      return
    }
    if (activeTool === 'pen') {
      const anchors = penRef.current
      if (anchors.length >= 2 && distance(start, anchors[0].point) <= 8 / zoom) {
        finishPen(true)
        return
      }
      event.currentTarget.setPointerCapture(event.pointerId)
      gesture.current = { kind: 'pen', pointerId: event.pointerId, start, current: start }
      setPenPointer(start)
      return
    }
    if (activeTool === 'text') {
      event.preventDefault()
      setTextDraft({ point: start, value: 'Text' })
      return
    }
    if (activeTool !== 'select') return

    const currentProject = useDocumentStore.getState().project
    const currentSelection = useSelectionStore.getState().selectedIds
    const target = event.target instanceof Element ? event.target : null
    const handle = target?.closest('[data-transform-handle]')?.getAttribute('data-transform-handle') as TransformHandle | null
    const selectionBox = unionBBoxes(currentSelection.map((id) => getNodeWorldBBox(displayProject, id)))

    if (handle && selectionBox) {
      event.preventDefault()
      event.stopPropagation()
      event.currentTarget.setPointerCapture(event.pointerId)
      const nodes = snapshotsFor(displayProject, currentSelection)
      if (handle === 'rotate') {
        const pivot = { x: selectionBox.x + selectionBox.width / 2, y: selectionBox.y + selectionBox.height / 2 }
        gesture.current = {
          kind: 'rotate', pointerId: event.pointerId, pivot,
          startAngle: Math.atan2(start.y - pivot.y, start.x - pivot.x),
          nodes, mergeKey: nextMergeKey('rotate'),
        }
      } else {
        gesture.current = {
          kind: 'scale', pointerId: event.pointerId, bbox: selectionBox,
          handle, nodes, mergeKey: nextMergeKey('scale'),
        }
      }
      return
    }

    const nodeElement = target?.closest<SVGGElement>('[data-node-id]')
    const nodeId = nodeElement?.dataset.nodeId
    if (nodeId && currentProject.nodes[nodeId]) {
      if (event.shiftKey && currentSelection.includes(nodeId)) {
        useSelectionStore.getState().select(currentSelection.filter((id) => id !== nodeId))
        return
      }
      const nextSelection = event.shiftKey
        ? [...new Set([...currentSelection, nodeId])]
        : currentSelection.includes(nodeId) ? currentSelection : [nodeId]
      useSelectionStore.getState().select(nextSelection)
      event.currentTarget.setPointerCapture(event.pointerId)
      gesture.current = {
        kind: 'move', pointerId: event.pointerId, start,
        nodes: snapshotsFor(displayProject, nextSelection), mergeKey: nextMergeKey('move'),
      }
      return
    }

    if (!event.shiftKey) useSelectionStore.getState().clear()
    event.currentTarget.setPointerCapture(event.pointerId)
    gesture.current = { kind: 'marquee', pointerId: event.pointerId, start, current: start, additive: event.shiftKey }
    setMarquee(normalizedBox(start, start))
  }, [activeTool, displayProject, finishPen, finishPolygon, nodeEditing, panX, panY, setPolygon, spacePressed, toProjectPoint, zoom])

  const onPointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (nodeEditing.onPointerMove(event)) return
    const current = gesture.current
    if (!current || current.pointerId !== event.pointerId) return

    if (current.kind === 'pan') {
      useViewportStore.getState().setViewport(
        zoom,
        current.startPan.x + event.clientX - current.startClient.x,
        current.startPan.y + event.clientY - current.startClient.y,
      )
      return
    }

    const point = toProjectPoint(event.clientX, event.clientY)
    if (current.kind === 'marquee') {
      current.current = point
      setMarquee(normalizedBox(current.start, point))
      return
    }
    if (current.kind === 'draw') {
      current.current = point
      setShapeDraft({ tool: current.tool, start: current.start, end: constrainedEnd(current.tool, current.start, point, event.shiftKey) })
      return
    }
    if (current.kind === 'pen') {
      current.current = point
      setPenPointer(point)
      return
    }

    const patches: Record<NodeId, NodePropsPatch> = {}
    if (current.kind === 'move') {
      const worldDelta = { x: point.x - current.start.x, y: point.y - current.start.y }
      current.nodes.forEach((snapshot) => {
        const delta = parentVector(snapshot.parentInverse, worldDelta)
        patches[snapshot.id] = { transform: { x: snapshot.transform.x + delta.x, y: snapshot.transform.y + delta.y } }
      })
    } else if (current.kind === 'scale') {
      const factors = scaleFactors(current.handle, current.bbox, point, event.shiftKey)
      const fixed = scaleFixedPoint(current.handle, current.bbox)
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
    command.label = current.kind === 'move' ? 'Move selection' : current.kind === 'scale' ? 'Scale selection' : 'Rotate selection'
    useDocumentStore.getState().execute(command)
  }, [nodeEditing, toProjectPoint, zoom])

  const endPointerGesture = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (nodeEditing.onPointerUp(event)) return
    const current = gesture.current
    if (!current || current.pointerId !== event.pointerId) return

    if (current.kind === 'marquee') {
      const box = normalizedBox(current.start, current.current)
      const threshold = 2 / useViewportStore.getState().zoom
      const matches = box.width >= threshold || box.height >= threshold
        ? visibleUnlockedLeafIds(displayProject).filter((id) => boxesIntersect(box, getNodeWorldBBox(displayProject, id)))
        : []
      useSelectionStore.getState().select(matches, current.additive)
      setMarquee(null)
    } else if (current.kind === 'draw') {
      const end = constrainedEnd(current.tool, current.start, current.current, event.shiftKey)
      if (current.tool === 'line') {
        addAndSelect(createLine({
          transform: { x: current.start.x, y: current.start.y },
          x2: end.x - current.start.x,
          y2: end.y - current.start.y,
        }))
      } else {
        const box = normalizedBox(current.start, end)
        if (current.tool === 'rect') {
          addAndSelect(createRect({
            width: Math.max(1, box.width), height: Math.max(1, box.height),
            transform: { x: box.x, y: box.y },
          }))
        } else {
          addAndSelect(createEllipse({
            rx: Math.max(0.5, box.width / 2), ry: Math.max(0.5, box.height / 2),
            transform: { x: box.x + box.width / 2, y: box.y + box.height / 2 },
          }))
        }
      }
      setShapeDraft(null)
    } else if (current.kind === 'pen') {
      const dragged = distance(current.start, current.current) >= 2 / zoom
      const delta = dragged
        ? { x: current.current.x - current.start.x, y: current.current.y - current.start.y }
        : { x: 0, y: 0 }
      setPen([...penRef.current, {
        point: current.start,
        in: { x: current.start.x - delta.x, y: current.start.y - delta.y },
        out: { x: current.start.x + delta.x, y: current.start.y + delta.y },
      }])
      setPenPointer(null)
    }
    if (current.kind === 'pan') setIsPanning(false)
    gesture.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }, [addAndSelect, displayProject, nodeEditing, setPen, zoom])

  const onDoubleClick = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    if (useToolStore.getState().active === 'polygon' && polygonRef.current.length >= 3) {
      event.preventDefault()
      finishPolygon()
      return
    }
    // Double-clicking a shape with the Select tool enters node editing on it.
    nodeEditing.onDoubleClick(event)
  }, [finishPolygon, nodeEditing])

  const onWheel = useCallback((event: ReactWheelEvent<HTMLDivElement>) => {
    if (!event.ctrlKey) return
    event.preventDefault()
    const bounds = event.currentTarget.getBoundingClientRect()
    const nextZoom = zoom * Math.exp(-event.deltaY * 0.002)
    zoomAtViewportPoint(nextZoom, event.clientX - bounds.left, event.clientY - bounds.top)
  }, [zoom, zoomAtViewportPoint])

  const cursorTool: ToolName = spacePressed ? 'hand' : activeTool

  return {
    marquee: marquee ?? nodeEditing.marquee,
    nodeEditing,
    shapeDraft,
    polygonPoints,
    penAnchors,
    penPointer,
    textDraft,
    cursorTool,
    spacePressed,
    isPanning,
    commitText,
    cancelText,
    setTextValue: (value: string) => setTextDraft((draft) => draft ? { ...draft, value } : null),
    onPointerDown,
    onPointerMove,
    onPointerUp: endPointerGesture,
    onPointerCancel: endPointerGesture,
    onDoubleClick,
    onWheel,
    zoomAtViewportPoint,
    // Paths under the Node tool wear anchors instead of a selection box.
    selectionBBox: unionBBoxes(
      selectedIds.filter((id) => !nodeEditing.editedIds.has(id))
        .map((id) => getNodeWorldBBox(displayProject, id)),
    ),
  }
}
