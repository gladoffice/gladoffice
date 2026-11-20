// SPDX-License-Identifier: Apache-2.0
/**
 * Path operations on layers (docs/spec/svg-effects.md, Path operations), for the editor's
 * commands and the agent's ops (which check their input first, `agent/path-ops.ts`):
 * reverse, simplify, break at an anchor and join end points, structural edits that `pathD`
 * keyframes of the same structure follow. A layer that is no readable path is left alone.
 */
import { simplifiableAnchors } from '../engine/path-ops'
import { parseEditablePath, type AnchorRef, type EditablePath } from '../engine/path-edit'
import type { NodeId, Project } from '../model/types'
import { ApplyPathStructureCommand, type PathStructureOp } from './path-commands'

/** Simplify's default: anchors within half a pixel of a straight line go. */
const SIMPLIFY_TOLERANCE = 0.5

/** The anchors of a path layer; null for any other layer or unreadable data. */
export function editablePath(project: Project, id: NodeId): EditablePath | null {
  const node = project.nodes[id]
  return node?.type === 'path' ? parseEditablePath(node.d) : null
}

function structural(project: Project, id: NodeId, op: PathStructureOp): Project {
  const result = ApplyPathStructureCommand(project, id, op)
  return result ? result.command.apply(project) : project
}

export function reversePaths(project: Project, ids: readonly NodeId[]): Project {
  return ids.reduce((next, id) => structural(next, id, { kind: 'reverse' }), project)
}

/** Removes anchors of straight runs within `tolerance` of the line; curves stay. */
export function simplifyPaths(
  project: Project,
  ids: readonly NodeId[],
  tolerance = SIMPLIFY_TOLERANCE,
): Project {
  return ids.reduce((next, id) => {
    const path = editablePath(next, id)
    const refs = path ? simplifiableAnchors(path, tolerance) : []
    return refs.length ? structural(next, id, { kind: 'delete', refs }) : next
  }, project)
}

export function breakPathAt(project: Project, id: NodeId, ref: AnchorRef): Project {
  return structural(project, id, { kind: 'break', ref })
}

export function joinPathEnds(
  project: Project,
  id: NodeId,
  from: AnchorRef,
  to: AnchorRef,
): Project {
  return structural(project, id, { kind: 'join', from, to })
}
