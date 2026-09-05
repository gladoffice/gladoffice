import { nanoid } from 'nanoid'
import { isConvertibleToPath } from '../engine/to-path'
import { createGroup } from '../model/factories'
import { findParentId } from '../model/geometry'
import type { NodeId, Project, SceneNode } from '../model/types'
import type { Command } from './commands'
import { useDocumentStore } from './document'
import { ConvertToPathCommand } from './path-commands'
import { useSelectionStore } from './selection'
import { GroupCommand, RemoveNodesCommand, UngroupCommand } from './structure-commands'

interface ClipboardSnapshot {
  roots: NodeId[]
  nodes: Record<NodeId, SceneNode>
  parents: Record<NodeId, NodeId | null>
}

let clipboard: ClipboardSnapshot | null = null
let pasteCount = 0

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

function collectSubtrees(project: Project, roots: NodeId[]): Record<NodeId, SceneNode> {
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

function cloneSnapshot(snapshot: ClipboardSnapshot, offset: number): ClipboardSnapshot {
  const idMap = new Map(Object.keys(snapshot.nodes).map((id) => [id, nanoid()]))
  const roots = snapshot.roots.map((id) => idMap.get(id)!).filter(Boolean)
  const rootSet = new Set(snapshot.roots)
  const nodes = Object.fromEntries(Object.entries(snapshot.nodes).map(([oldId, original]) => {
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
        ? { children: base.children.map((childId) => idMap.get(childId)).filter((childId): childId is string => Boolean(childId)) }
        : {}),
    } as SceneNode
    return [id, node]
  }))
  const parents = Object.fromEntries(snapshot.roots.map((oldId, index) => [roots[index], snapshot.parents[oldId] ?? null]))
  return { roots, nodes, parents }
}

function insertAfter(ids: NodeId[], afterId: NodeId, id: NodeId): NodeId[] {
  const index = ids.indexOf(afterId)
  if (index < 0) return [...ids, id]
  return [...ids.slice(0, index + 1), id, ...ids.slice(index + 1)]
}

function AddSnapshotCommand(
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
          rootIds = placement
            ? insertAfter(rootIds, placement.afterId, id)
            : [...rootIds, id]
        }
      })
      return { ...project, nodes, rootIds }
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}

export function hasClipboardContent(): boolean {
  return clipboard !== null && clipboard.roots.length > 0
}

export function copySelection(): void {
  const project = useDocumentStore.getState().project
  const roots = topLevelIds(project, useSelectionStore.getState().selectedIds)
  if (roots.length === 0) return
  clipboard = {
    roots,
    nodes: collectSubtrees(project, roots),
    parents: Object.fromEntries(roots.map((id) => [id, findParentId(project, id)])),
  }
  pasteCount = 0
}

export function pasteClipboard(): void {
  if (!clipboard) return
  pasteCount += 1
  const cloned = cloneSnapshot(clipboard, 10 * pasteCount)
  const placements = new Map<NodeId, { parentId: NodeId | null; afterId: NodeId }>()
  clipboard.roots.forEach((oldId, index) => {
    placements.set(cloned.roots[index], { parentId: clipboard!.parents[oldId] ?? null, afterId: oldId })
  })
  useDocumentStore.getState().execute(AddSnapshotCommand(cloned, placements))
  useSelectionStore.getState().select(cloned.roots)
}

export function duplicateSelection(): void {
  const project = useDocumentStore.getState().project
  const roots = topLevelIds(project, useSelectionStore.getState().selectedIds)
  if (roots.length === 0) return
  const source = {
    roots,
    nodes: collectSubtrees(project, roots),
    parents: Object.fromEntries(roots.map((id) => [id, findParentId(project, id)])),
  }
  const cloned = cloneSnapshot(source, 10)
  const placements = new Map<NodeId, { parentId: NodeId | null; afterId: NodeId }>()
  roots.forEach((oldId, index) => {
    placements.set(cloned.roots[index], { parentId: findParentId(project, oldId), afterId: oldId })
  })
  const command = AddSnapshotCommand(cloned, placements)
  command.label = roots.length === 1 ? 'Duplicate layer' : 'Duplicate layers'
  useDocumentStore.getState().execute(command)
  useSelectionStore.getState().select(cloned.roots)
}

export function deleteSelection(): void {
  const ids = useSelectionStore.getState().selectedIds
  if (ids.length === 0) return
  useDocumentStore.getState().execute(RemoveNodesCommand(ids))
  useSelectionStore.getState().clear()
}

/** True when Edit > Convert to Path would do something for this selection. */
export function canConvertSelectionToPath(): boolean {
  const project = useDocumentStore.getState().project
  return useSelectionStore.getState().selectedIds.some((id) => {
    const node = project.nodes[id]
    return node !== undefined && isConvertibleToPath(node)
  })
}

/** Turns every convertible shape of the selection into a path, in one entry. */
export function convertSelectionToPath(): void {
  const command = ConvertToPathCommand(useSelectionStore.getState().selectedIds)
  if (command) useDocumentStore.getState().execute(command)
}

export function groupSelection(): void {
  const project = useDocumentStore.getState().project
  const ids = topLevelIds(project, useSelectionStore.getState().selectedIds)
  if (ids.length === 0) return
  const group = createGroup({ id: nanoid(), name: 'Group' })
  useDocumentStore.getState().execute(GroupCommand(ids, group))
  if (useDocumentStore.getState().project.nodes[group.id]) {
    useSelectionStore.getState().select([group.id])
  }
}

export function ungroupSelection(): void {
  const project = useDocumentStore.getState().project
  const groups = useSelectionStore.getState().selectedIds.filter((id) => project.nodes[id]?.type === 'group')
  if (groups.length === 0) return
  const children = groups.flatMap((id) => {
    const node = project.nodes[id]
    return node?.type === 'group' ? node.children : []
  })
  useDocumentStore.getState().execute(UngroupCommand(groups))
  useSelectionStore.getState().select(children.filter((id) => useDocumentStore.getState().project.nodes[id]))
}
