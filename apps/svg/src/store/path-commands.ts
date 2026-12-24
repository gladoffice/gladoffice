// SPDX-License-Identifier: Apache-2.0
import { breakAtAnchor, joinEndpoints, reversePath } from '../engine/path-ops'
import {
  deleteAnchors,
  insertAnchor,
  movePathData,
  normalizePathData,
  parseEditablePath,
  pathStructureSignature,
  serializeEditablePath,
  setAnchorKind,
  setSubpathClosed,
} from '../engine/path-edit'
import type { AnchorKind, AnchorRef, EditablePath } from '../engine/path-edit'
import { isConvertibleToPath, shapeToPathData } from '../engine/to-path'
import { drawnPaint, transformAtOrigin } from '../model/geometry'
import type {
  AnimTrack,
  BaseNode,
  EllipseNode,
  KeyframeValue,
  LineNode,
  NodeId,
  PathNode,
  PolygonNode,
  Project,
  RectNode,
  SceneNode,
  ShapeNode,
} from '../model/types'
import type { Command } from './commands'
import { RemoveNodesCommand } from './structure-commands'

/**
 * Structural path commands. They rewrite the base `d` *and* every `pathD`
 * keyframe of a node in one undo entry, so they deliberately carry no
 * `nodePropsChange`: the animation interceptor must not turn them into a single
 * keyframe at the playhead.
 */

type ConvertibleNode = RectNode | EllipseNode | LineNode | PolygonNode | ShapeNode

/**
 * The list itself, refused by the type checker when a base field is missing from it; `origin`
 * is an `x` and `y`, which a path has not.
 */
function everyBaseField<const T extends ReadonlyArray<Exclude<keyof BaseNode, 'origin'>>>(
  fields: T & ([Exclude<keyof BaseNode, T[number] | 'origin'>] extends [never] ? unknown : never),
): T {
  return fields
}

/** Every field a layer has whatever its type that a path keeps. */
const BASE_FIELDS = everyBaseField([
  'id',
  'name',
  'visible',
  'locked',
  'opacity',
  'transform',
  'fill',
  'stroke',
  'attrs',
  'preservedChildren',
  'boneId',
  'blur',
  'shadow',
  'blend',
  'markerStart',
  'markerEnd',
])

/**
 * The fields every layer has, set ones only: what a path made from `node` keeps (Convert to
 * Path, a boolean op's result).
 */
export function baseFieldsOf(node: SceneNode): BaseNode {
  return Object.fromEntries(
    BASE_FIELDS.filter((field) => node[field] !== undefined).map((field) => [field, node[field]]),
  ) as unknown as BaseNode
}

/**
 * Unmodelled paint attributes that mean the same wherever the layer is: what a new outline in
 * its place (a boolean's) keeps. A clip, mask or filter reference, a style or class (which may
 * hold one) and anything in coordinates are left out.
 */
const PAINT_ATTRIBUTES = new Set([
  'fill-opacity',
  'stroke-opacity',
  'opacity',
  'mix-blend-mode',
  'isolation',
  'paint-order',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-dasharray',
  'stroke-dashoffset',
  'color',
  'visibility',
  'shape-rendering',
])

/**
 * The fields a new path in `node`'s place keeps (a boolean op's result): `baseFieldsOf` with
 * only the paint attributes that do not depend on its coordinates, and none of its kept
 * children (an animation there could set a clip again).
 */
export function presentationFieldsOf(node: SceneNode): BaseNode {
  const { attrs, preservedChildren: _children, ...base } = baseFieldsOf(node)
  const kept = Object.entries(attrs ?? {}).filter(([name]) => PAINT_ATTRIBUTES.has(name))
  return kept.length ? { ...base, attrs: Object.fromEntries(kept) } : base
}

/**
 * Drops the shape-specific fields and keeps everything a path also has. A path has no `origin`:
 * its data is at that point, in the coordinates its kept references are measured in.
 */
function toPathNode(node: ConvertibleNode): PathNode {
  const { origin, stroke } = node
  const path: PathNode = { ...baseFieldsOf(node), type: 'path', d: shapeToPathData(node) }
  if (!origin) return path
  return {
    ...path,
    d: movePathData(path.d, origin),
    transform: transformAtOrigin(node.transform, origin),
    fill: drawnPaint(node, node.fill),
    stroke: stroke && { ...stroke, paint: drawnPaint(node, stroke.paint) },
  }
}

/** A position track of a layer that lost its `origin` (`toPathNode`), so it moves as before. */
function trackAtOrigin(track: AnimTrack, node: SceneNode | undefined): AnimTrack {
  const { property } = track
  if (!node?.origin || (property !== 'x' && property !== 'y')) return track
  const by = node.origin[property]
  const keyframes = track.keyframes.map((key) =>
    typeof key.value === 'number' ? { ...key, value: key.value - by } : key,
  )
  return { ...track, keyframes }
}

function convertibleIds(project: Project, nodeIds: NodeId[]): NodeId[] {
  return nodeIds.filter((id) => {
    const node: SceneNode | undefined = project.nodes[id]
    return node !== undefined && isConvertibleToPath(node)
  })
}

/**
 * Replaces every convertible node of the selection with an equivalent path.
 * Identity, styling, preserved markup and animation tracks are untouched (but
 * `trackAtOrigin`): no v1 track references shape geometry, so the animation keeps running.
 */
export function ConvertToPathCommand(project: Project, nodeIds: NodeId[]): Command | null {
  const ids = convertibleIds(project, nodeIds)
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
      if (!changed) return project
      const tracks = project.tracks.map((track) =>
        nodes[track.nodeId] === project.nodes[track.nodeId]
          ? track
          : trackAtOrigin(track, project.nodes[track.nodeId]),
      )
      return { ...project, nodes, tracks }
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
export function NormalizePathCommand(project: Project, nodeId: NodeId): Command | null {
  const node = project.nodes[nodeId]
  if (!node || node.type !== 'path') return null

  const base = normalizePathData(node.d)
  const baseChanged = base !== null && base !== node.d
  const trackChanged = project.tracks.some(
    (track) => isPathDTrack(track, nodeId) && normalizedTrack(track) !== track,
  )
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
      const tracks = next.tracks.map((track) =>
        isPathDTrack(track, nodeId) ? normalizedTrack(track) : track,
      )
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
  // docs/spec/svg-effects.md, Path operations
  | { kind: 'reverse' }
  | { kind: 'break'; ref: AnchorRef }
  | { kind: 'join'; from: AnchorRef; to: AnchorRef }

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
    case 'reverse':
      return reversePath(path)
    case 'break':
      return breakAtAnchor(path, op.ref)
    case 'join':
      return joinEndpoints(path, op.from, op.to)
  }
}

/** Structure signatures of the edited base value, before and after the op. */
interface BaseStructure {
  before: string
  after: string
}

function baseStructure(path: EditablePath, edited: EditablePath): BaseStructure {
  return { before: pathStructureSignature(path), after: pathStructureSignature(edited) }
}

/**
 * The keyframe value after the op, or `null` when the keyframe cannot follow.
 *
 * Equal signatures *before* the op are not enough: the letters say `L` only when
 * both adjacent handles are missing, so two compatible values can still diverge
 * (deleting an anchor keeps the surviving outer handles, and a kind change
 * creates no handle towards a coincident neighbour). The result therefore has to
 * land on the same structure as the edited base as well.
 */
function followingValue(
  value: KeyframeValue,
  base: BaseStructure,
  op: PathStructureOp,
): string | null {
  if (typeof value !== 'string') return null
  const path = parseEditablePath(value)
  if (!path || pathStructureSignature(path) !== base.before) return null
  const edited = applyStructureOp(path, op)
  // An empty result is handled by removing the node, never by writing an empty `d`.
  if (edited.subpaths.length === 0 || pathStructureSignature(edited) !== base.after) return null
  return serializeEditablePath(edited)
}

/** Keyframes that follow the edit are rewritten; the others are left alone. */
function structuredTrack(track: AnimTrack, base: BaseStructure, op: PathStructureOp): AnimTrack {
  let changed = false
  const keyframes = track.keyframes.map((keyframe) => {
    const value = followingValue(keyframe.value, base, op)
    if (value === null || value === keyframe.value) return keyframe
    changed = true
    return { ...keyframe, value }
  })
  return changed ? { ...track, keyframes } : track
}

function incompatibleKeyframes(
  project: Project,
  nodeId: NodeId,
  base: BaseStructure,
  op: PathStructureOp,
): number {
  return project.tracks.reduce((count, track) => {
    if (!isPathDTrack(track, nodeId)) return count
    return (
      count +
      track.keyframes.filter((keyframe) => followingValue(keyframe.value, base, op) === null).length
    )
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
  project: Project,
  nodeId: NodeId,
  op: PathStructureOp,
): { command: Command; skippedKeyframes: number } | null {
  const node = project.nodes[nodeId]
  if (!node || node.type !== 'path') return null
  const base = parseEditablePath(node.d)
  if (!base) return null
  const editedBase = applyStructureOp(base, op)

  if (editedBase.subpaths.length === 0) {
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
      const edited = applyStructureOp(path, op)
      if (edited.subpaths.length === 0) return current
      const structure = baseStructure(path, edited)

      let next = current
      const d = serializeEditablePath(edited)
      if (d !== target.d) {
        next = { ...next, nodes: { ...next.nodes, [nodeId]: { ...target, d } } }
      }
      const tracks = next.tracks.map((track) =>
        isPathDTrack(track, nodeId) ? structuredTrack(track, structure, op) : track,
      )
      if (tracks.some((track, index) => track !== next.tracks[index])) next = { ...next, tracks }
      return next
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
  return {
    command,
    skippedKeyframes: incompatibleKeyframes(project, nodeId, baseStructure(base, editedBase), op),
  }
}
