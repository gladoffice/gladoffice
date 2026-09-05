import { nodeWithOverrides } from '../engine/apply'
import {
  moveAnchors,
  parseEditablePath,
  segmentCount,
  serializeEditablePath,
} from '../engine/path-edit'
import type { AnchorKind, AnchorRef, EditablePath } from '../engine/path-edit'
import { sampleProject } from '../engine/sample'
import { msg } from '../i18n'
import { applyMatrix, findParentId, getNodeWorldMatrix, invertMatrix } from '../model/geometry'
import type { NodeId, Project, Vec2 } from '../model/types'
import { SetNodePropsCommand } from './commands'
import { useDocumentStore } from './document'
import { useNodeEditStore } from './node-edit'
import type { AnchorSelection } from './node-edit'
import { ApplyPathStructureCommand } from './path-commands'
import type { PathStructureOp } from './path-commands'
import { usePlaybackStore } from './playback'
import { useSelectionStore } from './selection'
import { showToast } from './toasts'

/**
 * Node tool actions shared by the canvas, the keyboard and the inspector:
 * structural edits (one `ApplyPathStructureCommand` per path, one toast per
 * action, anchor selection remapped afterwards) and the geometric nudge, which
 * stays on the `d` patch channel so it lands on the keyframe at the playhead.
 */

let editSequence = 0

function nextMergeKey(kind: string): string {
  editSequence += 1
  return `node-${kind}-${editSequence}`
}

/** Hidden and locked paths are never edited, whichever ancestor carries it. */
export function isEditableNode(project: Project, id: NodeId): boolean {
  const visited = new Set<NodeId>()
  let current: NodeId | null = id
  while (current && !visited.has(current)) {
    const node = project.nodes[current]
    if (!node || !node.visible || node.locked) return false
    visited.add(current)
    current = findParentId(project, current)
  }
  return true
}

/**
 * The project as it is drawn right now: node edits follow the playhead, like
 * the overlay does, so an edit on an animated path starts from what is visible.
 */
export function displayedProject(): Project {
  const project = useDocumentStore.getState().project
  const overrides = sampleProject(project, usePlaybackStore.getState().currentTime)
  if (overrides.size === 0) return project
  return {
    ...project,
    nodes: Object.fromEntries(Object.entries(project.nodes).map(([id, node]) => (
      [id, nodeWithOverrides(node, overrides.get(id))]
    ))),
  }
}

/** The editable path of a node, or `null` when it is not an editable path. */
export function editablePathOf(project: Project, nodeId: NodeId): EditablePath | null {
  const node = project.nodes[nodeId]
  if (!node || node.type !== 'path' || !isEditableNode(project, nodeId)) return null
  return parseEditablePath(node.d)
}

/** Selected anchors grouped per path, in the order the paths were selected. */
export function selectedAnchorsByNode(): Map<NodeId, AnchorRef[]> {
  const grouped = new Map<NodeId, AnchorRef[]>()
  for (const anchor of useNodeEditStore.getState().selected) {
    const refs = grouped.get(anchor.nodeId) ?? []
    refs.push({ subpath: anchor.subpath, index: anchor.index })
    grouped.set(anchor.nodeId, refs)
  }
  return grouped
}

function reportSkipped(count: number): void {
  if (count <= 0) return
  const message = count === 1
    ? msg('nodeEdit.keyframeSkipped')
    : msg('nodeEdit.keyframesSkipped', { count })
  showToast(message, 'warning')
}

/**
 * Runs one structural op. Returns how many keyframes could not follow, or
 * `null` when the path could not be edited at all.
 */
function executeStructureOp(
  nodeId: NodeId,
  op: PathStructureOp,
  mergeKey?: string,
): number | null {
  const result = ApplyPathStructureCommand(nodeId, op)
  if (!result) return null
  if (mergeKey) result.command.mergeKey = mergeKey
  useDocumentStore.getState().execute(result.command)
  return result.skippedKeyframes
}

function commitPathData(nodeId: NodeId, path: EditablePath, mergeKey: string): void {
  const command = SetNodePropsCommand([nodeId], { d: serializeEditablePath(path) })
  command.label = 'Move anchors'
  command.mergeKey = mergeKey
  useDocumentStore.getState().execute(command)
}

/** Inserts an anchor on a segment and leaves it as the anchor selection. */
export function insertAnchorOnSegment(
  nodeId: NodeId,
  subpath: number,
  segment: number,
  t: number,
): void {
  const skipped = executeStructureOp(nodeId, { kind: 'insert', subpath, segment, t })
  if (skipped === null) return
  useNodeEditStore.getState().select([{ nodeId, subpath, index: segment + 1 }])
  reportSkipped(skipped)
}

/**
 * Deletes the selected anchors, per path, in one undo entry. Every deleted
 * anchor leaves the selection; a path that loses all of its anchors is removed.
 */
export function deleteSelectedAnchors(): void {
  const grouped = selectedAnchorsByNode()
  if (grouped.size === 0) return
  const mergeKey = nextMergeKey('delete')
  const edited = new Set<NodeId>()
  let skipped = 0
  for (const [nodeId, refs] of grouped) {
    const result = executeStructureOp(nodeId, { kind: 'delete', refs }, mergeKey)
    if (result === null) continue
    edited.add(nodeId)
    skipped += result
  }
  if (edited.size === 0) return

  // Only the anchors that were really deleted leave the selection.
  const kept = useNodeEditStore.getState().selected.filter((anchor) => !edited.has(anchor.nodeId))
  useNodeEditStore.getState().select(kept)
  // A path that lost every anchor is gone; it must not stay selected either.
  const nodes = useDocumentStore.getState().project.nodes
  const selectedIds = useSelectionStore.getState().selectedIds
  const remaining = selectedIds.filter((id) => nodes[id])
  if (remaining.length !== selectedIds.length) useSelectionStore.getState().select(remaining)
  reportSkipped(skipped)
}

/** Corner / smooth / symmetric for every selected anchor; the selection stays. */
export function setSelectedAnchorKind(kind: AnchorKind): void {
  const grouped = selectedAnchorsByNode()
  if (grouped.size === 0) return
  const mergeKey = nextMergeKey('kind')
  let skipped = 0
  for (const [nodeId, refs] of grouped) {
    skipped += executeStructureOp(nodeId, { kind: 'setKind', refs, anchorKind: kind }, mergeKey) ?? 0
  }
  reportSkipped(skipped)
}

/** Segments between two selected neighbours, highest index first. */
export function adjacentSelectedSegments(
  path: EditablePath,
  refs: AnchorRef[],
): Array<{ subpath: number; segment: number }> {
  const selected = new Map<number, Set<number>>()
  for (const ref of refs) {
    const indices = selected.get(ref.subpath) ?? new Set<number>()
    indices.add(ref.index)
    selected.set(ref.subpath, indices)
  }

  const segments: Array<{ subpath: number; segment: number }> = []
  for (const [subpathIndex, indices] of selected) {
    const subpath = path.subpaths[subpathIndex]
    if (!subpath) continue
    for (let segment = 0; segment < segmentCount(subpath); segment += 1) {
      const next = (segment + 1) % subpath.anchors.length
      if (indices.has(segment) && indices.has(next)) segments.push({ subpath: subpathIndex, segment })
    }
  }
  // Higher segments first: inserting there never shifts the lower indices.
  return segments.sort((left, right) => (
    left.subpath === right.subpath ? right.segment - left.segment : right.subpath - left.subpath
  ))
}

/**
 * Inserts a midpoint anchor between each pair of adjacent selected anchors and
 * selects the new anchors.
 */
export function addNodeBetweenSelectedAnchors(): void {
  const project = displayedProject()
  const grouped = selectedAnchorsByNode()
  if (grouped.size === 0) return
  const mergeKey = nextMergeKey('add')
  const inserted: AnchorSelection[] = []
  let skipped = 0

  for (const [nodeId, refs] of grouped) {
    const path = editablePathOf(project, nodeId)
    if (!path) continue
    for (const { subpath, segment } of adjacentSelectedSegments(path, refs)) {
      const result = executeStructureOp(nodeId, { kind: 'insert', subpath, segment, t: 0.5 }, mergeKey)
      if (result === null) continue
      skipped += result
      // Earlier inserts sit at higher indices, so they move up by one.
      for (const anchor of inserted) {
        if (anchor.nodeId === nodeId && anchor.subpath === subpath) anchor.index += 1
      }
      inserted.push({ nodeId, subpath, index: segment + 1 })
    }
  }

  if (inserted.length > 0) useNodeEditStore.getState().select(inserted)
  reportSkipped(skipped)
}

/** Closes or opens every subpath that holds a selected anchor. */
export function setSelectedSubpathsClosed(closed: boolean): void {
  const grouped = selectedAnchorsByNode()
  if (grouped.size === 0) return
  const mergeKey = nextMergeKey('close')
  let skipped = 0
  for (const [nodeId, refs] of grouped) {
    for (const subpath of new Set(refs.map((ref) => ref.subpath))) {
      skipped += executeStructureOp(nodeId, { kind: 'setClosed', subpath, closed }, mergeKey) ?? 0
    }
  }
  reportSkipped(skipped)
}

/** Moves the selected anchors by a document-space delta (arrow keys). */
export function nudgeSelectedAnchors(delta: Vec2): void {
  const project = displayedProject()
  const grouped = selectedAnchorsByNode()
  if (grouped.size === 0) return
  const mergeKey = nextMergeKey('nudge')

  for (const [nodeId, refs] of grouped) {
    const path = editablePathOf(project, nodeId)
    if (!path) continue
    const inverse = invertMatrix(getNodeWorldMatrix(project, nodeId))
    if (!inverse) continue
    const origin = applyMatrix(inverse, { x: 0, y: 0 })
    const moved = applyMatrix(inverse, delta)
    commitPathData(
      nodeId,
      moveAnchors(path, refs, { x: moved.x - origin.x, y: moved.y - origin.y }),
      mergeKey,
    )
  }
}

/** Selects every anchor of the paths the Node tool is editing. */
export function selectAllAnchors(): void {
  const project = displayedProject()
  const anchors = useSelectionStore.getState().selectedIds.flatMap<AnchorSelection>((nodeId) => {
    const path = editablePathOf(project, nodeId)
    if (!path) return []
    return path.subpaths.flatMap((subpath, subpathIndex) => (
      subpath.anchors.map((_, index) => ({ nodeId, subpath: subpathIndex, index }))
    ))
  })
  if (anchors.length > 0) useNodeEditStore.getState().select(anchors)
}
