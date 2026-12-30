// SPDX-License-Identifier: Apache-2.0
// The SmartArt node panel's actions on a page (docs/spec/smartart.md, Node panel); which
// action is which op, and whether it applies, is diagram-core's (shared with Docs).
import { actionOp, canApplyAction, type DiagramAction } from '@gladoffice/diagram-core'
import type { CanvasElement, Page } from '../types'
import { safeImageSrc } from '../export/safe-image-src'
import { editDiagram, isDiagram, nodeOfChild, type DiagramGroup } from './element'

/** the diagram group `id` is or is in, and the node a child draws (else the last node) */
export function diagramOf(
  elements: readonly CanvasElement[],
  id: string,
): { group: DiagramGroup; nodeId: string } | null {
  for (const el of elements) {
    if (el.type !== 'group') continue
    if (isDiagram(el) && (el.id === id || el.children.some((c) => c.id === id)))
      return {
        group: el,
        nodeId: nodeOfChild(el, id) ?? el.diagram.nodes[el.diagram.nodes.length - 1]!.id,
      }
    const inner = diagramOf(el.children, id)
    if (inner) return inner
  }
  return null
}

/**
 * One action on the diagram that element `id` is or is in, in place. Returns what to
 * select next (the acted-on node's text box, or the group), or undefined when nothing
 * changed.
 */
export function smartArtAction(page: Page, id: string, action: DiagramAction): string | undefined {
  const hit = diagramOf(page.elements, id)
  if (!hit || !canApplyAction(hit.group.diagram, hit.nodeId, action)) return undefined
  // a picture from the document only, as the .glad reader takes it (smartart.md, Pictures)
  if (typeof action === 'object' && 'picture' in action && action.picture !== null)
    if (!safeImageSrc(action.picture)) return undefined
  const { textId } = editDiagram(hit.group, actionOp(action, hit.nodeId))
  return textId ?? hit.group.id
}
