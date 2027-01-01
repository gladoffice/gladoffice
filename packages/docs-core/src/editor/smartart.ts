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
  DiagramOpError,
  pictureBytes,
  diagramDrawing,
  isGraphLayout,
  themePalette,
  type Diagram,
  type DiagramAction,
  type DiagramOp,
} from '@gladoffice/diagram-core'
import type { DiagramDisplay } from '@gladoffice/docx-engine'
import { diagramOfAttrs, SMARTART_BOX } from './smartart-attrs'
import { selectedSmartArt, smartArtPickKey } from './smartart-pick'

/** a document theme's colours, for a mind map or a flowchart */
type Colors = Parameters<typeof themePalette>[0]
const colorsOf = (editor: Editor): Colors => editor.storage.smartArtPick?.themeColors

/** a diagram's display, drawn by our layout */
const diagramDisplayOf = (
  diagram: Diagram,
  w: number,
  h: number,
  colors: Colors,
): DiagramDisplay => ({
  widthPx: w,
  heightPx: h,
  shapes: diagramDrawing(diagram, w, h, themePalette(colors)),
  diagram,
})

/** the outline as the agent reads it: layout, then each node's id, level, kind, text, links and state */
export const smartArtOutline = (diagram: Diagram): string =>
  `${diagram.layout}; ` +
  diagram.nodes
    .map((n) => {
      const about = [
        n.level && `level ${n.level}`,
        n.kind,
        n.collapsed && 'collapsed',
        n.label && `label "${n.label}"`,
        ...(n.links ?? []).map((l) => `links to ${l.to}${l.label ? ` "${l.label}"` : ''}`),
      ].filter(Boolean)
      return `${n.id}${about.length ? ` (${about.join(', ')})` : ''}: ${n.text}`
    })
    .join('; ')

/** the attributes that show and save `diagram` in its box */
const drawnAttrs = (diagram: Diagram, colors: Colors, w = SMARTART_BOX.w, h = SMARTART_BOX.h) => ({
  previewText: smartArtOutline(diagram),
  genDiagram: diagram,
  diagramDisplay: diagramDisplayOf(diagram, w, h, colors),
})

/** a new block's attributes, for the document in `editor`, in a text column of `columnPx` */
export function newSmartArtAttrs(
  diagram: Diagram,
  editor?: Editor,
  columnPx: number = SMARTART_BOX.w,
) {
  const w = Math.floor(Math.min(SMARTART_BOX.w, columnPx))
  const h = Math.round((w * SMARTART_BOX.h) / SMARTART_BOX.w)
  return {
    docxIndex: null,
    blockType: 'passthrough',
    label: 'SmartArt',
    ...drawnAttrs(diagram, editor && colorsOf(editor), w, h),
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
  editor?: Editor,
): Record<string, unknown> | null {
  const diagram = diagramOfAttrs(attrs)
  if (!diagram) return null
  if (op.op === 'setPicture' && op.picture !== null && !pictureBytes(op.picture))
    throw new DiagramOpError('a node picture is a PNG, JPEG or GIF data:image URL')
  const display = attrs.diagramDisplay as DiagramDisplay | null
  const next = applyDiagramOp(diagram, op).diagram
  const [w, h] = [display?.widthPx || undefined, display?.heightPx || undefined]
  const ours = drawnAttrs(next, editor && colorsOf(editor), w, h)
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
  editor?: Editor,
): Record<string, unknown> | null {
  const diagram = diagramOfAttrs(attrs)
  const id = nodeId ?? diagram?.nodes.at(-1)?.id
  if (!diagram || !id || !canApplyAction(diagram, id, action)) return null
  const picture = typeof action === 'object' && 'picture' in action ? action.picture : null
  if (picture !== null && !pictureBytes(picture)) return null
  return editSmartArtAttrs(attrs, actionOp(action, id), editor)
}

/** draws the diagrams that the save will draw in the theme's colours again; no undo step, as the
 * theme change is none. `opened`: also those the file has, which the save then draws too */
export function redrawSmartArt(editor: Editor, opened: boolean): void {
  if (editor.isDestroyed) return
  const { tr } = editor.state
  tr.doc.forEach((node, pos) => {
    const diagram = opened ? diagramOfAttrs(node.attrs) : (node.attrs.genDiagram as Diagram | null)
    const was = node.attrs.diagramDisplay as DiagramDisplay | null
    if (!diagram || !was || !isGraphLayout(diagram.layout)) return
    const now = {
      ...was,
      ...diagramDisplayOf(diagram, was.widthPx, was.heightPx, colorsOf(editor)),
    }
    if (JSON.stringify(now.shapes) !== JSON.stringify(was.shapes))
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, genDiagram: diagram, diagramDisplay: now })
  })
  if (tr.docChanged) editor.view.dispatch(tr.setMeta('addToHistory', false))
}

/**
 * One node panel action on the selected SmartArt block, in one undo step; the block stays
 * selected and the acted-on node (a new one after add) stays picked. False when it cannot
 * apply.
 */
export function smartArtCommand(editor: Editor, action: DiagramAction): boolean {
  const hit = selectedSmartArt(editor.state)
  if (!hit) return false
  const attrs = smartArtActionAttrs(hit.attrs, action, hit.nodeId, editor)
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
