// SPDX-License-Identifier: Apache-2.0
import { sampledProjectAt } from '../engine/apply'
import { isConvertibleToPath } from '../engine/to-path'
import { createGroup } from '../model/factories'
import {
  applyMatrix,
  findParentId,
  getNodeParentWorldMatrix,
  invertMatrix,
} from '../model/geometry'
import type { NodeId, Project, SceneNode, Vec2 } from '../model/types'
import { SetNodePropsCommand } from './commands'
import type { Command, NodePropsPatch } from './commands'
import type { ClipboardSnapshot, Editor } from './editor.svelte'
import { ConvertToPathCommand } from './path-commands'
import {
  ArrangeCommand,
  GroupCommand,
  RemoveNodesCommand,
  UngroupCommand,
  type ArrangeDirection,
} from './structure-commands'

function topLevelIds(project: Project, ids: NodeId[]): NodeId[] {
  const selected = new Set(ids.filter((id) => project.nodes[id]))
  return [...selected].filter((id) => {
    let parentId = findParentId(project, id)
    const seen = new Set<NodeId>()
    while (parentId && !seen.has(parentId)) {
      if (selected.has(parentId)) return false
      seen.add(parentId)
      parentId = findParentId(project, parentId)
    }
    return true
  })
}

export function collectSubtrees(project: Project, roots: NodeId[]): Record<NodeId, SceneNode> {
  const nodes: Record<NodeId, SceneNode> = {}
  const visit = (id: NodeId) => {
    if (nodes[id]) return
    const node = project.nodes[id]
    if (!node) return
    nodes[id] = structuredClone(node)
    if (node.type === 'group') node.children.forEach(visit)
  }
  roots.forEach(visit)
  return nodes
}

export function cloneSnapshot(snapshot: ClipboardSnapshot, offset: number): ClipboardSnapshot {
  const idMap = new Map<string, string>(
    Object.keys(snapshot.nodes).map((id) => [id, crypto.randomUUID()]),
  )
  const roots = snapshot.roots.map((id) => idMap.get(id)!).filter(Boolean)
  const rootSet = new Set(snapshot.roots)
  const nodes = Object.fromEntries(
    Object.entries(snapshot.nodes).map(([oldId, original]) => {
      const id = idMap.get(oldId)!
      const base = structuredClone(original)
      const node = {
        ...base,
        id,
        name: `${base.name} copy`,
        transform: rootSet.has(oldId)
          ? { ...base.transform, x: base.transform.x + offset, y: base.transform.y + offset }
          : base.transform,
        ...(base.type === 'group'
          ? {
              children: base.children
                .map((childId) => idMap.get(childId))
                .filter((childId): childId is string => Boolean(childId)),
            }
          : {}),
      } as SceneNode
      return [id, node]
    }),
  )
  const parents = Object.fromEntries(
    snapshot.roots.map((oldId, index) => [roots[index], snapshot.parents[oldId] ?? null]),
  )
  return { roots, nodes, parents }
}

function insertAfter(ids: NodeId[], afterId: NodeId, id: NodeId): NodeId[] {
  const index = ids.indexOf(afterId)
  if (index < 0) return [...ids, id]
  return [...ids.slice(0, index + 1), id, ...ids.slice(index + 1)]
}

export function AddSnapshotCommand(
  snapshot: ClipboardSnapshot,
  placements?: Map<NodeId, { parentId: NodeId | null; afterId: NodeId }>,
): Command {
  return {
    label: snapshot.roots.length === 1 ? 'Paste layer' : 'Paste layers',
    apply(project) {
      if (Object.keys(snapshot.nodes).some((id) => project.nodes[id])) return project
      let rootIds = project.rootIds
      const nodes: Record<NodeId, SceneNode> = { ...project.nodes, ...snapshot.nodes }

      snapshot.roots.forEach((id) => {
        const placement = placements?.get(id)
        const parent = placement?.parentId ? nodes[placement.parentId] : null
        if (placement?.parentId && parent?.type === 'group') {
          nodes[parent.id] = {
            ...parent,
            children: insertAfter(parent.children, placement.afterId, id),
          }
        } else {
          rootIds = placement ? insertAfter(rootIds, placement.afterId, id) : [...rootIds, id]
        }
      })
      return { ...project, nodes, rootIds }
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}

export function hasClipboardContent(editor: Editor): boolean {
  return editor.clipboard !== null && editor.clipboard.roots.length > 0
}

/** Copied nodes leave their bones behind: the clipboard may be pasted into another document. */
function withoutBones(nodes: Record<NodeId, SceneNode>): Record<NodeId, SceneNode> {
  for (const node of Object.values(nodes)) delete node.boneId
  return nodes
}

export function copySelection(editor: Editor): void {
  const project = editor.document.project
  const roots = topLevelIds(project, editor.selection.selectedIds)
  if (roots.length === 0) return
  editor.clipboard = {
    roots,
    nodes: withoutBones(collectSubtrees(project, roots)),
    parents: Object.fromEntries(roots.map((id) => [id, findParentId(project, id)])),
  }
  editor.pasteCount = 0
}

export function pasteClipboard(editor: Editor): void {
  const clipboard = editor.clipboard
  if (!clipboard) return
  editor.pasteCount += 1
  const cloned = cloneSnapshot(clipboard, 10 * editor.pasteCount)
  const placements = new Map<NodeId, { parentId: NodeId | null; afterId: NodeId }>()
  clipboard.roots.forEach((oldId, index) => {
    placements.set(cloned.roots[index], {
      parentId: clipboard.parents[oldId] ?? null,
      afterId: oldId,
    })
  })
  editor.document.execute(AddSnapshotCommand(cloned, placements))
  editor.selection.select(cloned.roots)
}

/**
 * Copies the selected layers beside themselves and selects the copies. Alt-drag passes
 * `offset: 0` and its move's `mergeKey`, so the copy and the move are one undo step.
 */
export function duplicateSelection(
  editor: Editor,
  { offset = 10, mergeKey }: { offset?: number; mergeKey?: string } = {},
): void {
  const project = editor.document.project
  const roots = topLevelIds(project, editor.selection.selectedIds)
  if (roots.length === 0) return
  const source = {
    roots,
    nodes: collectSubtrees(project, roots),
    parents: Object.fromEntries(roots.map((id) => [id, findParentId(project, id)])),
  }
  const cloned = cloneSnapshot(source, offset)
  const placements = new Map<NodeId, { parentId: NodeId | null; afterId: NodeId }>()
  roots.forEach((oldId, index) => {
    placements.set(cloned.roots[index], { parentId: findParentId(project, oldId), afterId: oldId })
  })
  const command = AddSnapshotCommand(cloned, placements)
  command.label = roots.length === 1 ? 'Duplicate layer' : 'Duplicate layers'
  if (mergeKey) command.mergeKey = mergeKey
  editor.document.execute(command)
  editor.selection.select(cloned.roots)
}

/** Copy, then delete, as one undo step for the delete. */
export function cutSelection(editor: Editor): void {
  const ids = editor.selection.selectedIds
  if (ids.length === 0) return
  copySelection(editor)
  const command = RemoveNodesCommand(ids)
  command.label = ids.length === 1 ? 'Cut layer' : 'Cut layers'
  editor.document.execute(command)
  editor.selection.clear()
}

/** Every visible, unlocked top-level layer. */
export function selectAll(editor: Editor): void {
  const project = editor.document.project
  editor.selection.select(
    project.rootIds.filter((id) => {
      const node = project.nodes[id]
      return node !== undefined && node.visible && !node.locked
    }),
  )
}

/** Bring forward, send backward, to front or to back. */
export function arrangeSelection(editor: Editor, direction: ArrangeDirection): void {
  const ids = editor.selection.selectedIds
  if (ids.length > 0) editor.document.execute(ArrangeCommand(ids, direction))
}

/**
 * Moves the selected unlocked layers by a distance on the artboard, as shown at the
 * playhead (Animate mode keys it like a drag). One call is one undo step.
 */
export function nudgeSelection(editor: Editor, delta: Vec2): void {
  // Sampled values, without the bone pose folded in: a part keeps its own transform.
  const project = sampledProjectAt(editor.document.project, editor.playback.currentTime)
  const patches: Record<NodeId, NodePropsPatch> = {}
  for (const id of topLevelIds(project, editor.selection.selectedIds)) {
    const node = project.nodes[id]
    const inverse = node && !node.locked && invertMatrix(getNodeParentWorldMatrix(project, id))
    if (!node || !inverse) continue
    const origin = applyMatrix(inverse, { x: 0, y: 0 })
    const point = applyMatrix(inverse, delta)
    patches[id] = {
      transform: {
        x: node.transform.x + point.x - origin.x,
        y: node.transform.y + point.y - origin.y,
      },
    }
  }
  const ids = Object.keys(patches)
  if (ids.length === 0) return
  const command = SetNodePropsCommand(ids, patches)
  command.label = 'Nudge selection'
  editor.document.execute(command)
}

export function deleteSelection(editor: Editor): void {
  const ids = editor.selection.selectedIds
  if (ids.length === 0) return
  editor.document.execute(RemoveNodesCommand(ids))
  editor.selection.clear()
}

/** True when Edit > Convert to Path would do something for this selection. */
export function canConvertSelectionToPath(editor: Editor): boolean {
  const project = editor.document.project
  return editor.selection.selectedIds.some((id) => {
    const node = project.nodes[id]
    return node !== undefined && isConvertibleToPath(node)
  })
}

/** Turns every convertible shape of the selection into a path, in one entry. */
export function convertSelectionToPath(editor: Editor): void {
  const command = ConvertToPathCommand(editor.document.project, editor.selection.selectedIds)
  if (command) editor.document.execute(command)
}

export function groupSelection(editor: Editor): void {
  const project = editor.document.project
  const ids = topLevelIds(project, editor.selection.selectedIds)
  if (ids.length === 0) return
  const group = createGroup({ id: crypto.randomUUID(), name: 'Group' })
  editor.document.execute(GroupCommand(ids, group))
  if (editor.document.project.nodes[group.id]) {
    editor.selection.select([group.id])
  }
}

export function ungroupSelection(editor: Editor): void {
  const project = editor.document.project
  const groups = editor.selection.selectedIds.filter((id) => project.nodes[id]?.type === 'group')
  if (groups.length === 0) return
  const children = groups.flatMap((id) => {
    const node = project.nodes[id]
    return node?.type === 'group' ? node.children : []
  })
  editor.document.execute(UngroupCommand(groups))
  editor.selection.select(children.filter((id) => editor.document.project.nodes[id]))
}
