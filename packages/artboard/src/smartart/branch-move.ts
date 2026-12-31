// SPDX-License-Identifier: Apache-2.0
// Moving a mind map's or a flowchart's branch to another node, by a drag or by keyboard
// (docs/spec/diagrams.md, Moving a branch): nothing changes before the drop.
import {
  canApplyAction,
  subtreeEnd,
  type DiagramAction,
  type DiagramNode,
} from '@gladoffice/diagram-core'
import { branchTarget, showBranchTarget } from '../components/canvas/flowMove.svelte'
import { editor } from '../store/editorStore.svelte'
import { startDrag } from '../utils/drag'
import { deltaToLocal } from '../utils/transform'
import { graphNodeOf, isHiddenCount, type DiagramGroup } from './find'

/** the shown nodes that can take the branch `nodeId`, in outline order, each with its shape's id */
export function takers(group: DiagramGroup, nodeId: string): { node: string; id: string }[] {
  const { layout, nodes } = group.diagram
  if (layout === 'mind-map' && nodes[0]!.id === nodeId) return []
  const parts = group.diagramParts ?? {}
  const shapes = new Map(
    group.children.flatMap((c) =>
      c.type === 'shape' && !c.hidden && parts[c.id] ? [[parts[c.id]!, c.id] as const] : [],
    ),
  )
  return nodes.flatMap(({ id: node }) => {
    const id = shapes.get(node)
    return id && canApplyAction(group.diagram, nodeId, { moveTo: node }) ? [{ node, id }] : []
  })
}

/** what the keyboard carries; its place is `branchTarget` */
let carried: { from: string; to: ReturnType<typeof takers> } | null = null

/** Alt+Enter on the node drawn by `id`: picks its branch up, over the nearest node before it */
export function carry(group: DiagramGroup, nodeId: string, id: string): boolean {
  const to = takers(group, nodeId)
  if (!to.length) return false
  const place = (node: string) => group.diagram.nodes.findIndex((n) => n.id === node)
  const before = to.filter((t) => place(t.node) < place(nodeId)).at(-1)
  carried = { from: id, to }
  showBranchTarget((before ?? to[0]!).id)
  return true
}

/** a key while `id`'s branch is carried: the drop's action, or true for a step; any other key puts
 * it back, and is false when the page may still have it. False too when none is carried */
export function carryKey(id: string, key: string): DiagramAction | boolean {
  const over = carried?.from === id ? branchTarget() : null
  const at = carried?.to.findIndex((t) => t.id === over) ?? -1
  if (at < 0) return false
  const { to } = carried!
  if (key.startsWith('Arrow')) {
    const next = at + (key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 1)
    showBranchTarget(to[Math.min(Math.max(next, 0), to.length - 1)]!.id)
    return true
  }
  // a modifier on its own is no answer yet
  if (['Alt', 'Shift', 'Control', 'Meta'].includes(key)) return true
  carried = null
  showBranchTarget(null)
  if (key === 'Enter') return { moveTo: to[at]!.node }
  // these would change the node that was only to be put back
  return [...key].length === 1 || ['Tab', 'Delete', 'Backspace', 'F2'].includes(key)
}

/** the ids of what draws the branch at `nodes[i]`, but for its links */
function drawnBy(group: DiagramGroup, nodes: readonly DiagramNode[], i: number): string[] {
  const branch = new Set(nodes.slice(i, subtreeEnd(nodes, i)).map((n) => n.id))
  const parts = group.diagramParts ?? {}
  return group.children.flatMap((c) => (branch.has(parts[c.id] ?? '') ? [c.id] : []))
}

/**
 * Starts a drag of the branch of the node that `id` draws; false when the press is not on a node
 * that can move, or asks for a copy. `root` holds the drawn page. A click on the number of hidden
 * nodes opens their branch.
 */
export function dragBranch(
  e: PointerEvent,
  id: string,
  root: HTMLElement,
  run: (action: DiagramAction) => void,
): boolean {
  if (e.altKey || e.ctrlKey || e.metaKey || editor.selection.length > 1) return false
  const hit = graphNodeOf(editor.page.elements, id)
  if (!hit || hit.group.locked) return false
  const { group, nodeId } = hit
  if (isHiddenCount(group, id)) {
    startDrag(e, {
      onMove: () => {},
      onEnd: (moved, ev) => !moved && ev.type === 'pointerup' && run('expand'),
    })
    return true
  }
  if (group.diagramParts?.[id] !== nodeId) return false
  const to = takers(group, nodeId)
  if (!to.length) return false
  const parts = group.diagramParts!
  let lifted: { style: CSSStyleDeclaration; opacity: string; press: string }[] = []
  let over: (typeof to)[number] | undefined
  startDrag(e, {
    onStart: () => {
      const { nodes } = group.diagram
      lifted = drawnBy(
        group,
        nodes,
        nodes.findIndex((n) => n.id === nodeId),
      )
        .flatMap((el) => [
          ...root.querySelectorAll<HTMLElement>(`[data-el-id="${CSS.escape(el)}"]`),
        ])
        .map(({ style }) => ({ style, opacity: style.opacity, press: style.pointerEvents }))
      for (const { style } of lifted) {
        style.willChange = 'translate'
        style.opacity = '0.6'
        style.pointerEvents = 'none'
      }
    },
    onMove: (dx, dy, ev) => {
      const by = deltaToLocal(dx / editor.zoom, dy / editor.zoom, group.rotation)
      for (const { style } of lifted) style.translate = `${by.dx}px ${by.dy}px`
      const under = document
        .elementFromPoint(ev.clientX, ev.clientY)
        ?.closest<HTMLElement>('[data-el-id]')?.dataset.elId
      over = to.find((t) => under && t.node === parts[under])
      showBranchTarget(over?.id ?? null)
    },
    onEnd: (moved, ev) => {
      for (const { style, opacity, press } of lifted) {
        style.willChange = ''
        style.translate = ''
        style.opacity = opacity
        style.pointerEvents = press
      }
      showBranchTarget(null)
      if (moved && over && ev.type === 'pointerup') run({ moveTo: over.node })
    },
  })
  return true
}
