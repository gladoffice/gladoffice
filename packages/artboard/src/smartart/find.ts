// SPDX-License-Identifier: Apache-2.0
// Which diagram and node an element is of (docs/spec/smartart.md, Element and editor): what the
// canvas asks at every press, apart from the layout and the edits, which load on use.
import { isGraphLayout, type Diagram } from '@gladoffice/diagram-core'
import type { CanvasElement, GroupElement } from '../types'

export type DiagramGroup = GroupElement & { diagram: Diagram }

/** the node a child of a diagram group draws (a label: whose link it is on), if any: a link's line
 * draws none */
export function nodeOfChild(group: DiagramGroup, childId: string): string | undefined {
  const parts = group.diagramParts ?? {}
  const part = Object.hasOwn(parts, childId) ? parts[childId] : undefined
  return part?.replace(/^(?:label|link|more):([^>]+).*$|^line:.*$/, '$1')
}

const linesOf = (text: string) =>
  text
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)

/**
 * Whether a file's own drawing still says what its outline says. A diagram from a file shows
 * that drawing until its first node op draws ours in its place, so text typed into the
 * drawing would be lost: from then on the group is plain shapes.
 */
function drawingMatches(group: DiagramGroup): boolean {
  const known = new Set(group.diagram.nodes.flatMap((n) => linesOf(n.text)))
  const says = (els: readonly CanvasElement[]): boolean =>
    els.every((el) =>
      el.type === 'group'
        ? says(el.children)
        : !('text' in el) ||
          typeof el.text !== 'string' ||
          linesOf(el.text).every((line) => known.has(line)),
    )
  return says(group.children)
}

export const isDiagram = (el: CanvasElement | undefined): el is DiagramGroup =>
  el?.type === 'group' &&
  !!el.diagram &&
  !el.autoLayout &&
  (!!el.diagramParts || drawingMatches(el as DiagramGroup))

/** the diagram group `id` is or is in, and the node a child draws (else the last node; a mind
 * map's root) */
export function diagramOf(
  elements: readonly CanvasElement[],
  id: string,
): { group: DiagramGroup; nodeId: string } | null {
  for (const el of elements) {
    if (el.type !== 'group') continue
    if (isDiagram(el) && (el.id === id || el.children.some((c) => c.id === id)))
      return {
        group: el,
        nodeId:
          nodeOfChild(el, id) || el.diagram.nodes.at(el.diagram.layout === 'mind-map' ? 0 : -1)!.id,
      }
    const inner = diagramOf(el.children, id)
    if (inner) return inner
  }
  return null
}

/** whether a child says how many nodes a collapsed branch hides: it opens it, and is no text to
 * type in */
export const isHiddenCount = (group: GroupElement | undefined, id: string): boolean =>
  !!group?.diagramParts?.[id]?.startsWith('more:')

/** the mind map or flowchart that a selected child is of, and the child's node (diagrams.md) */
export function graphNodeOf(elements: readonly CanvasElement[], id: string) {
  const hit = diagramOf(elements, id)
  return hit && hit.group.id !== id && isGraphLayout(hit.group.diagram.layout) ? hit : null
}

/**
 * What the canvas asks of a selected node; set by the node panel's module (panel.ts), which loads
 * with the panel at the first selection.
 */
export const diagramNode: {
  /** a key on a node or (`typing`) in its text; true when it was the diagram's */
  key?: (id: string, e: KeyboardEvent, typing?: boolean) => boolean
  /** a press on `id`, drawn in `root`: true when a drag of it moves its branch, not the diagram */
  drag?: (e: PointerEvent, id: string, root: HTMLElement) => boolean
  /** the text edit of `id` ends; true when it is a node's, which stays though empty */
  leftText?: (id: string) => boolean
} = {}
