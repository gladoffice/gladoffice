// SPDX-License-Identifier: Apache-2.0
// The SmartArt node panel's actions on a page (docs/spec/smartart.md, Node panel); which
// action is which op, and whether it applies, is diagram-core's (shared with Docs).
import { actionOp, canApplyAction, type DiagramAction } from '@gladoffice/diagram-core'
import type { ArtboardDocument } from '../types'
import { safeImageSrc } from '../export/safe-image-src'
import { graphLook } from './graph'
import { editDiagram } from './element'
import { diagramOf } from './find'

/**
 * One action on the diagram that element `id` is or is in, in place. Returns what to
 * select next (the acted-on node's text box, or the group), or undefined when nothing
 * changed.
 */
export function smartArtAction(
  doc: ArtboardDocument,
  page: number,
  id: string,
  action: DiagramAction,
): string | undefined {
  const hit = diagramOf(doc.pages[page]!.elements, id)
  if (!hit || !canApplyAction(hit.group.diagram, hit.nodeId, action)) return undefined
  // a picture from the document only, as the .glad reader takes it (smartart.md, Pictures)
  if (typeof action === 'object' && 'picture' in action && action.picture !== null)
    if (!safeImageSrc(action.picture)) return undefined
  const { textId } = editDiagram(hit.group, actionOp(action, hit.nodeId), graphLook(doc, page))
  return textId ?? hit.group.id
}
