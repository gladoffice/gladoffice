import {
  deleteAnchors,
  insertAnchor,
  normalizePathData,
  parseEditablePath,
  pathStructureSignature,
  serializeEditablePath,
  setAnchorKind,
  setSubpathClosed,
} from '../engine/path-edit'
import type { AnchorKind, AnchorRef, EditablePath } from '../engine/path-edit'
import { isConvertibleToPath, shapeToPathData } from '../engine/to-path'
import type {
  AnimTrack,
  EllipseNode,
  LineNode,
  NodeId,
  PathNode,
  PolygonNode,
  Project,
  RectNode,
  SceneNode,
} from '../model/types'
import type { Command } from './commands'
import { useDocumentStore } from './document'
import { RemoveNodesCommand } from './structure-commands'

/**
 * Structural path commands. They rewrite the base `d` *and* every `pathD`
 * keyframe of a node in one undo entry, so they deliberately carry no
 * `nodePropsChange`: the animation interceptor must not turn them into a single
 * keyframe at the playhead.
 */

type ConvertibleNode = RectNode | EllipseNode | LineNode | PolygonNode

/** Drops the shape-specific fields and keeps everything a path also has. */
function toPathNode(node: ConvertibleNode): PathNode {
  return {
    type: 'path',
    d: shapeToPathData(node),
    id: node.id,
    name: node.name,
    visible: node.visible,
    locked: node.locked,
    opacity: node.opacity,
    transform: node.transform,
    fill: node.fill,
    stroke: node.stroke,
    ...(node.attrs === undefined ? {} : { attrs: node.attrs }),
    ...(node.preservedChildren === undefined ? {} : { preservedChildren: node.preservedChildren }),
  }
}

function convertibleIds(project: Project, nodeIds: NodeId[]): NodeId[] {
  return nodeIds.filter((id) => {
    const node: SceneNode | undefined = project.nodes[id]
    return node !== undefined && isConvertibleToPath(node)
  })
}

/**
 * Replaces every convertible node of the selection with an equivalent path.
 * Identity, styling, preserved markup and animation tracks are untouched — no
 * v1 track references shape geometry, so the animation keeps running.
 */
export function ConvertToPathCommand(nodeIds: NodeId[]): Command | null {
  const ids = convertibleIds(useDocumentStore.getState().project, nodeIds)
  if (ids.length === 0) return null

  return {
    label: 'command.convertToPath',
    apply(project) {
      const nodes = { ...project.nodes }
      let changed = false
      for (const id of ids) {
        const node = project.nodes[id]
        if (!node || !isConvertibleToPath(node)) continue
        nodes[id] = toPathNode(node)
        changed = true
      }
      return changed ? { ...project, nodes } : project
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}

function normalizedTrack(track: AnimTrack): AnimTrack {
  let changed = false
  const keyframes = track.keyframes.map((keyframe) => {
    if (typeof keyframe.value !== 'string') return keyframe
    const value = normalizePathData(keyframe.value)
    if (value === null || value === keyframe.value) return keyframe
    changed = true
    return { ...keyframe, value }
  })
  return changed ? { ...track, keyframes } : track
}

function isPathDTrack(track: AnimTrack, nodeId: NodeId): boolean {
  return track.nodeId === nodeId && track.property === 'pathD'
}

/**
 * Rewrites a path into the absolute `M`/`L`/`C`/`Z` form the node editor works
 * on, base value and every `pathD` keyframe together, so all of them keep the
 * same command structure. Unparsable data is left alone.
 */
export function NormalizePathCommand(nodeId: NodeId): Command | null {
  const project = useDocumentStore.getState().project
  const node = project.nodes[nodeId]
  if (!node || node.type !== 'path') return null

  const base = normalizePathData(node.d)
  const baseChanged = base !== null && base !== node.d
  const trackChanged = project.tracks.some((track) => (
    isPathDTrack(track, nodeId) && normalizedTrack(track) !== track
  ))
  if (!baseChanged && !trackChanged) return null

  return {
    label: 'command.normalizePath',
    apply(current) {
      const target = current.nodes[nodeId]
      if (!target || target.type !== 'path') return current
      const normalized = normalizePathData(target.d)
      let next = current
      if (normalized !== null && normalized !== target.d) {
        next = { ...next, nodes: { ...next.nodes, [nodeId]: { ...target, d: normalized } } }
      }
      const tracks = next.tracks.map((track) => (
        isPathDTrack(track, nodeId) ? normalizedTrack(track) : track
      ))
      if (tracks.some((track, index) => track !== next.tracks[index])) next = { ...next, tracks }
      return next
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}

/** One structural change of a path, addressed by index so keyframes can follow. */
export type PathStructureOp =
  | { kind: 'insert'; subpath: number; segment: number; t: number }
  | { kind: 'delete'; refs: AnchorRef[] }
  | { kind: 'setKind'; refs: AnchorRef[]; anchorKind: AnchorKind }
  | { kind: 'setClosed'; subpath: number; closed: boolean }

function applyStructureOp(path: EditablePath, op: PathStructureOp): EditablePath {
  switch (op.kind) {
    case 'insert':
      return insertAnchor(path, op.subpath, op.segment, op.t)
    case 'delete':
      return deleteAnchors(path, op.refs)
    case 'setKind':
      return setAnchorKind(path, op.refs, op.anchorKind)
    case 'setClosed':
      return setSubpathClosed(path, op.subpath, op.closed)
  }
}

/** The op applied to `d`, or `null` when it cannot or must not be written. */
function structuredPathData(d: string, op: PathStructureOp): string | null {
  const path = parseEditablePath(d)
  if (!path) return null
  const next = applyStructureOp(path, op)
  // An empty result is handled by removing the node, never by writing an empty `d`.
  return next.subpaths.length === 0 ? null : serializeEditablePath(next)
}

/** Keyframes that share the base structure follow the edit; the others cannot. */
function structuredTrack(track: AnimTrack, signature: string, op: PathStructureOp): AnimTrack {
  let changed = false
  const keyframes = track.keyframes.map((keyframe) => {
    if (typeof keyframe.value !== 'string') return keyframe
    const path = parseEditablePath(keyframe.value)
    if (!path || pathStructureSignature(path) !== signature) return keyframe
    const value = structuredPathData(keyframe.value, op)
    if (value === null || value === keyframe.value) return keyframe
    changed = true
    return { ...keyframe, value }
  })
  return changed ? { ...track, keyframes } : track
}

function incompatibleKeyframes(project: Project, nodeId: NodeId, signature: string): number {
  return project.tracks.reduce((count, track) => {
    if (!isPathDTrack(track, nodeId)) return count
    return count + track.keyframes.filter((keyframe) => {
      if (typeof keyframe.value !== 'string') return true
      const path = parseEditablePath(keyframe.value)
      return !path || pathStructureSignature(path) !== signature
    }).length
  }, 0)
}

/**
 * A structural edit of a path: the same index-based operation is applied to the
 * base `d` and to every `pathD` keyframe that still shares its structure, in one
 * undo entry, so path morphing keeps working. Keyframes that were already
 * incompatible stay as they are and are reported through `skippedKeyframes`.
 * Deleting the last anchors removes the node instead of leaving an empty path.
 */
export function ApplyPathStructureCommand(
  nodeId: NodeId,
  op: PathStructureOp,
): { command: Command; skippedKeyframes: number } | null {
  const project = useDocumentStore.getState().project
  const node = project.nodes[nodeId]
  if (!node || node.type !== 'path') return null
  const base = parseEditablePath(node.d)
  if (!base) return null

  if (applyStructureOp(base, op).subpaths.length === 0) {
    const command = RemoveNodesCommand([nodeId])
    command.label = 'command.editPath'
    return { command, skippedKeyframes: 0 }
  }

  const command: Command = {
    label: 'command.editPath',
    apply(current) {
      const target = current.nodes[nodeId]
      if (!target || target.type !== 'path') return current
      const path = parseEditablePath(target.d)
      if (!path) return current
      const signature = pathStructureSignature(path)

      let next = current
      const d = structuredPathData(target.d, op)
      if (d !== null && d !== target.d) {
        next = { ...next, nodes: { ...next.nodes, [nodeId]: { ...target, d } } }
      }
      const tracks = next.tracks.map((track) => (
        isPathDTrack(track, nodeId) ? structuredTrack(track, signature, op) : track
      ))
      if (tracks.some((track, index) => track !== next.tracks[index])) next = { ...next, tracks }
      return next
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
  return { command, skippedKeyframes: incompatibleKeyframes(project, nodeId, pathStructureSignature(base)) }
}
