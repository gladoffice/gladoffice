// SPDX-License-Identifier: Apache-2.0
// SmartArt in Docs (docs/spec/smartart.md, Editing in Docs): a protected block drawn from our
// layout (diagram-core `diagramDrawing`) and saved from its outline (`genDiagram`); node
// actions are diagram-core's, as in Slides' node panel.
import type { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import {
  actionOp,
  applyDiagramOp,
  canApplyAction,
  createDiagram,
  DiagramOpError,
  pictureBytes,
  sampleDiagram,
  diagramDrawing,
  type Diagram,
  type DiagramAction,
  type DiagramLayout,
  type DiagramOp,
} from '@gladoffice/diagram-core'
import type { DiagramDisplay } from '@gladoffice/docx-engine'
import { diagramOfAttrs, SMARTART_BOX } from './smartart-attrs'
import { selectedSmartArt, smartArtPickKey } from './smartart-pick'

/** a diagram's display, drawn by our layout */
const diagramDisplayOf = (diagram: Diagram, w: number, h: number): DiagramDisplay => ({
  widthPx: w,
  heightPx: h,
  shapes: diagramDrawing(diagram, w, h),
  diagram,
})

/** the outline as the agent reads it: layout, then each node's id, level and text */
export const smartArtOutline = (diagram: Diagram): string =>
  `${diagram.layout}; ` +
  diagram.nodes.map((n) => `${n.id}${n.level ? ` (level ${n.level})` : ''}: ${n.text}`).join('; ')

/** the attributes that show and save `diagram` in its box */
const drawnAttrs = (diagram: Diagram, w = SMARTART_BOX.w, h = SMARTART_BOX.h) => ({
  previewText: smartArtOutline(diagram),
  genDiagram: diagram,
  diagramDisplay: diagramDisplayOf(diagram, w, h),
})

/** a new block's attributes in `layout`, from labels and levels or the layout's sample */
export function newSmartArtAttrs(
  layout: DiagramLayout,
  labels?: readonly string[],
  levels?: readonly number[],
  sampleText = 'Text',
) {
  // createDiagram normalizes: a first level above 0 or a skipped level would name no parent
  const diagram = labels?.length
    ? createDiagram(layout, labels, levels)
    : sampleDiagram(layout, sampleText)
  return {
    docxIndex: null,
    blockType: 'passthrough',
    label: 'SmartArt',
    ...drawnAttrs(diagram),
  }
}

/**
 * The attributes after one op on the block's outline, or null when it has none. An edited
 * Word diagram keeps its `docxIndex`: the save writes the diagram anew into that paragraph.
 * The op's errors (DiagramOpError) are the caller's to report. A node picture is bytes the
 * docx can hold.
 */
export function editSmartArtAttrs(
  attrs: Record<string, unknown>,
  op: DiagramOp,
): Record<string, unknown> | null {
  const diagram = diagramOfAttrs(attrs)
  if (!diagram) return null
  if (op.op === 'setPicture' && op.picture !== null && !pictureBytes(op.picture))
    throw new DiagramOpError('a node picture is a PNG, JPEG or GIF data:image URL')
  const display = attrs.diagramDisplay as DiagramDisplay | null
  const next = applyDiagramOp(diagram, op).diagram
  const ours = drawnAttrs(next, display?.widthPx || undefined, display?.heightPx || undefined)
  return {
    ...attrs,
    ...ours,
    // where Word placed it (anchor offsets, wrap) stays; only the shapes are ours
    diagramDisplay: { ...display, ...ours.diagramDisplay },
  }
}

/** a node panel action on node `nodeId` (else the last node), or null when it cannot apply */
export function smartArtActionAttrs(
  attrs: Record<string, unknown>,
  action: DiagramAction,
  nodeId?: string,
): Record<string, unknown> | null {
  const diagram = diagramOfAttrs(attrs)
  const id = nodeId ?? diagram?.nodes.at(-1)?.id
  if (!diagram || !id || !canApplyAction(diagram, id, action)) return null
  const picture = typeof action === 'object' && 'picture' in action ? action.picture : null
  if (picture !== null && !pictureBytes(picture)) return null
  return editSmartArtAttrs(attrs, actionOp(action, id))
}

/**
 * One node panel action on the selected SmartArt block, in one undo step; the block stays
 * selected and the acted-on node (a new one after add) stays picked. False when it cannot
 * apply.
 */
export function smartArtCommand(editor: Editor, action: DiagramAction): boolean {
  const hit = selectedSmartArt(editor.state)
  if (!hit) return false
  const attrs = smartArtActionAttrs(hit.attrs, action, hit.nodeId)
  if (!attrs) return false
  const before = new Set(hit.diagram.nodes.map((n) => n.id))
  const after = diagramOfAttrs(attrs)!.nodes
  const nodeId = after.find((n) => !before.has(n.id))?.id ?? hit.nodeId
  const tr = editor.state.tr.setNodeMarkup(hit.pos, undefined, attrs)
  tr.setSelection(NodeSelection.create(tr.doc, hit.pos)).setMeta(smartArtPickKey, {
    pos: hit.pos,
    nodeId,
  })
  editor.view.dispatch(tr)
  return true
}
