// SPDX-License-Identifier: Apache-2.0
/**
 * The agent's path operations (docs/spec/svg-effects.md, Path operations): the input is
 * checked here and the edits are the editor's own (`store/path-ops.ts`); offset is the
 * agent's only, with the clipper the batch runner loads.
 */
import { OpError } from '@gladoffice/platform/op-catalog'
import { isEndAnchor } from '../engine/path-ops'
import type { AnchorRef, EditablePath } from '../engine/path-edit'
import type { NodeId, PathNode, Project } from '../model/types'
import {
  breakPathAt,
  editablePath,
  joinPathEnds,
  reversePaths,
  simplifyPaths,
} from '../store/path-ops'
import type { Clipper } from './boolean'
import { offsetPathData } from './path-offset'
import type { OffsetCorners } from '../engine/path-ops'

function pathOf(project: Project, id: NodeId): { node: PathNode; path: EditablePath } {
  const node = project.nodes[id]
  if (!node) throw new OpError(`no layer "${id}"`, 'target_not_found')
  if (node.type !== 'path')
    throw new OpError(`"${id}" is a ${node.type}, not a path (turn it into one with toPath)`)
  const path = editablePath(project, id)
  if (!path) throw new OpError(`the path data of "${id}" cannot be read`)
  return { node, path }
}

export function reversePathsOp(project: Project, ids: readonly NodeId[]): Project {
  for (const id of ids) pathOf(project, id)
  return reversePaths(project, ids)
}

export function simplifyPathsOp(
  project: Project,
  ids: readonly NodeId[],
  tolerance?: number,
): Project {
  for (const id of ids) pathOf(project, id)
  return simplifyPaths(project, ids, tolerance)
}

function anchorOf(path: EditablePath, id: NodeId, ref: AnchorRef): void {
  const subpath = path.subpaths[ref.subpath]
  if (!subpath)
    throw new OpError(`"${id}" has ${path.subpaths.length} subpath(s); subpath counts from 0`)
  if (!subpath.anchors[ref.index])
    throw new OpError(
      `subpath ${ref.subpath} of "${id}" has ${subpath.anchors.length} anchors; index counts from 0`,
    )
}

export function breakPathOp(project: Project, id: NodeId, ref: AnchorRef): Project {
  const { path } = pathOf(project, id)
  anchorOf(path, id, ref)
  const subpath = path.subpaths[ref.subpath]!
  if (!subpath.closed && (ref.index === 0 || ref.index === subpath.anchors.length - 1))
    throw new OpError('that anchor already ends its subpath; break at an inner anchor')
  return breakPathAt(project, id, ref)
}

export function joinPathOp(project: Project, id: NodeId, from: AnchorRef, to: AnchorRef): Project {
  const { path } = pathOf(project, id)
  anchorOf(path, id, from)
  anchorOf(path, id, to)
  const same = from.subpath === to.subpath && from.index === to.index
  if (same || !isEndAnchor(path, from) || !isEndAnchor(path, to))
    throw new OpError('join takes two different end anchors of open subpaths')
  return joinPathEnds(project, id, from, to)
}

export type OffsetRefusalReason = 'keyframes' | 'unreadable' | 'empty'

/** Why a path cannot be offset; the editor names the reason in the user's language. */
export class OffsetRefusal extends OpError {
  constructor(
    readonly nodeId: string,
    readonly cause: OffsetRefusalReason,
    detail: string,
  ) {
    super(`"${nodeId}" ${detail}`)
  }
}

/** Grows (or shrinks, negative) each path's filled region by `distance` in its own units. */
export function offsetPaths(
  project: Project,
  ids: readonly NodeId[],
  distance: number,
  clip: Clipper,
  corners: OffsetCorners = { join: 'round' },
): Project {
  const nodes = { ...project.nodes }
  for (const id of ids) {
    const { node } = pathOf(project, id)
    if (project.tracks.some((track) => track.nodeId === id && track.property === 'pathD'))
      throw new OffsetRefusal(
        id,
        'keyframes',
        'has path keyframes (pathD), which an offset cannot follow',
      )
    let result: ReturnType<typeof offsetPathData>
    try {
      result = offsetPathData(node.d, distance, node.attrs?.['fill-rule'], clip, corners)
    } catch {
      // polygon-clipping throws on a few outlines ("Unable to complete output ring")
      result = null
    }
    if (!result) throw new OffsetRefusal(id, 'unreadable', 'has path data that cannot be read')
    if (!result.d) throw new OffsetRefusal(id, 'empty', `offset by ${distance} leaves nothing`)
    const attrs = { ...node.attrs }
    if (result.holes) attrs['fill-rule'] = 'evenodd'
    else delete attrs['fill-rule']
    const next: PathNode = { ...node, d: result.d }
    if (Object.keys(attrs).length) next.attrs = attrs
    else delete next.attrs
    nodes[id] = next
  }
  return { ...project, nodes }
}
