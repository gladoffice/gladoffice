// SPDX-License-Identifier: Apache-2.0
import {
  moveAnchors,
  parseEditablePath,
  segmentCount,
  serializeEditablePath,
} from '../engine/path-edit'
import type { AnchorKind, AnchorRef, EditablePath } from '../engine/path-edit'
import { isBent } from '../bones/skin'
import { msg } from '../i18n'
import { applyMatrix, findParentId, getNodeWorldMatrix, invertMatrix } from '../model/geometry'
import type { NodeId, Project, Vec2 } from '../model/types'
import { forAll, SetNodePropsCommand } from './commands'
import type { AnchorSelection, Editor } from './editor.svelte'
import { ApplyPathStructureCommand } from './path-commands'
import type { PathStructureOp } from './path-commands'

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

/**
 * Hidden and locked paths are never edited, whichever ancestor carries it, nor one shown bent by
 * its bones: its points on screen are not the document's.
 */
export function isEditableNode(
  project: Project,
  id: NodeId,
  parents?: ReadonlyMap<NodeId, NodeId>,
): boolean {
  if (isBent(project.nodes[id])) return false
  const visited = new Set<NodeId>()
  let current: NodeId | null = id
  while (current && !visited.has(current)) {
    const node = project.nodes[current]
    if (!node || !node.visible || node.locked) return false
    visited.add(current)
    current = parents ? (parents.get(current) ?? null) : findParentId(project, current)
  }
  return true
}

/**
 * The project as it is drawn right now: node edits follow the playhead, like
 * the overlay does, so an edit on an animated path starts from what is visible.
 */
function displayedProject(editor: Editor): Project {
  return editor.displayProject
}

/** The editable path of a node, or `null` when it is not an editable path. */
function editablePathOf(project: Project, nodeId: NodeId): EditablePath | null {
  const node = project.nodes[nodeId]
  if (!node || node.type !== 'path' || !isEditableNode(project, nodeId)) return null
  return parseEditablePath(node.d)
}

/** Selected anchors grouped per path, in the order the paths were selected. */
function selectedAnchorsByNode(editor: Editor): Map<NodeId, AnchorRef[]> {
  const grouped = new Map<NodeId, AnchorRef[]>()
  for (const anchor of editor.nodeEdit.selected) {
    const refs = grouped.get(anchor.nodeId) ?? []
    refs.push({ subpath: anchor.subpath, index: anchor.index })
    grouped.set(anchor.nodeId, refs)
  }
  return grouped
}

function reportSkipped(editor: Editor, count: number): void {
  if (count <= 0) return
  const message =
    count === 1 ? msg('nodeEdit.keyframeSkipped') : msg('nodeEdit.keyframesSkipped', { count })
  editor.showToast(message)
}

/**
 * Runs one structural op. Returns how many keyframes could not follow, or
 * `null` when the path could not be edited at all.
 */
function executeStructureOp(
  editor: Editor,
  nodeId: NodeId,
  op: PathStructureOp,
  mergeKey?: string,
): number | null {
  const result = ApplyPathStructureCommand(editor.document.project, nodeId, op)
  if (!result) return null
  if (mergeKey) result.command.mergeKey = mergeKey
  editor.document.execute(result.command)
  return result.skippedKeyframes
}

function commitPathData(
  editor: Editor,
  nodeId: NodeId,
  path: EditablePath,
  mergeKey: string,
): void {
  const command = SetNodePropsCommand([nodeId], forAll({ d: serializeEditablePath(path) }))
  command.label = 'Move anchors'
  command.mergeKey = mergeKey
  editor.document.execute(command)
}

/** Inserts an anchor on a segment and leaves it as the anchor selection. */
export function insertAnchorOnSegment(
  editor: Editor,
  nodeId: NodeId,
  subpath: number,
  segment: number,
  t: number,
): void {
  const skipped = executeStructureOp(editor, nodeId, { kind: 'insert', subpath, segment, t })
  if (skipped === null) return
  editor.nodeEdit.select([{ nodeId, subpath, index: segment + 1 }])
  reportSkipped(editor, skipped)
}

/**
 * Deletes the selected anchors, per path, in one undo entry. Every deleted
 * anchor leaves the selection; a path that loses all of its anchors is removed.
 */
export function deleteSelectedAnchors(editor: Editor): void {
  const grouped = selectedAnchorsByNode(editor)
  if (grouped.size === 0) return
  const mergeKey = nextMergeKey('delete')
  const edited = new Set<NodeId>()
  let skipped = 0
  for (const [nodeId, refs] of grouped) {
    const result = executeStructureOp(editor, nodeId, { kind: 'delete', refs }, mergeKey)
    if (result === null) continue
    edited.add(nodeId)
    skipped += result
  }
  if (edited.size === 0) return

  // Only the anchors that were really deleted leave the selection.
  const kept = editor.nodeEdit.selected.filter((anchor) => !edited.has(anchor.nodeId))
  editor.nodeEdit.select(kept)
  // A path that lost every anchor is gone; it must not stay selected either.
  const nodes = editor.document.project.nodes
  const selectedIds = editor.selection.selectedIds
  const remaining = selectedIds.filter((id) => nodes[id])
  if (remaining.length !== selectedIds.length) editor.selection.select(remaining)
  reportSkipped(editor, skipped)
}

/** Corner / smooth / symmetric for every selected anchor; the selection stays. */
export function setSelectedAnchorKind(editor: Editor, kind: AnchorKind): void {
  const grouped = selectedAnchorsByNode(editor)
  if (grouped.size === 0) return
  const mergeKey = nextMergeKey('kind')
  let skipped = 0
  for (const [nodeId, refs] of grouped) {
    skipped +=
      executeStructureOp(editor, nodeId, { kind: 'setKind', refs, anchorKind: kind }, mergeKey) ?? 0
  }
  reportSkipped(editor, skipped)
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
      if (indices.has(segment) && indices.has(next))
        segments.push({ subpath: subpathIndex, segment })
    }
  }
  // Higher segments first: inserting there never shifts the lower indices.
  return segments.sort((left, right) =>
    left.subpath === right.subpath ? right.segment - left.segment : right.subpath - left.subpath,
  )
}

/**
 * Inserts a midpoint anchor between each pair of adjacent selected anchors and
 * selects the new anchors.
 */
export function addNodeBetweenSelectedAnchors(editor: Editor): void {
  const project = displayedProject(editor)
  const grouped = selectedAnchorsByNode(editor)
  if (grouped.size === 0) return
  const mergeKey = nextMergeKey('add')
  const inserted: AnchorSelection[] = []
  let skipped = 0

  for (const [nodeId, refs] of grouped) {
    const path = editablePathOf(project, nodeId)
    if (!path) continue
    for (const { subpath, segment } of adjacentSelectedSegments(path, refs)) {
      const result = executeStructureOp(
        editor,
        nodeId,
        { kind: 'insert', subpath, segment, t: 0.5 },
        mergeKey,
      )
      if (result === null) continue
      skipped += result
      // Earlier inserts sit at higher indices, so they move up by one.
      for (const anchor of inserted) {
        if (anchor.nodeId === nodeId && anchor.subpath === subpath) anchor.index += 1
      }
      inserted.push({ nodeId, subpath, index: segment + 1 })
    }
  }

  if (inserted.length > 0) editor.nodeEdit.select(inserted)
  reportSkipped(editor, skipped)
}

/** Closes or opens every subpath that holds a selected anchor. */
export function setSelectedSubpathsClosed(editor: Editor, closed: boolean): void {
  const grouped = selectedAnchorsByNode(editor)
  if (grouped.size === 0) return
  const mergeKey = nextMergeKey('close')
  let skipped = 0
  for (const [nodeId, refs] of grouped) {
    for (const subpath of new Set(refs.map((ref) => ref.subpath))) {
      skipped +=
        executeStructureOp(editor, nodeId, { kind: 'setClosed', subpath, closed }, mergeKey) ?? 0
    }
  }
  reportSkipped(editor, skipped)
}

/** Moves the selected anchors by a document-space delta (arrow keys). */
export function nudgeSelectedAnchors(editor: Editor, delta: Vec2): void {
  const project = displayedProject(editor)
  const grouped = selectedAnchorsByNode(editor)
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
      editor,
      nodeId,
      moveAnchors(path, refs, { x: moved.x - origin.x, y: moved.y - origin.y }),
      mergeKey,
    )
  }
}

/** Selects every anchor of the paths the Node tool is editing. */
export function selectAllAnchors(editor: Editor): void {
  const project = displayedProject(editor)
  const anchors = editor.selection.selectedIds.flatMap<AnchorSelection>((nodeId) => {
    const path = editablePathOf(project, nodeId)
    if (!path) return []
    return path.subpaths.flatMap((subpath, subpathIndex) =>
      subpath.anchors.map((_, index) => ({ nodeId, subpath: subpathIndex, index })),
    )
  })
  if (anchors.length > 0) editor.nodeEdit.select(anchors)
}
