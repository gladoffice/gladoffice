// SPDX-License-Identifier: Apache-2.0
import { canApplyAction, isRightToLeft, type DiagramAction } from '@gladoffice/diagram-core'
import { deleteWithUndo } from '../components/actions'
import { editor, findElement } from '../store/editorStore.svelte'
import type { CanvasElement } from '../types'
import { graphLook } from './graph'
import { smartArtAction } from './edit'
import { editDiagram, nodeTextIds, redrawDiagram, syncDiagramText } from './element'
import { carry, carryKey, dragBranch } from './branch-move'
import { diagramNode, diagramOf, graphNodeOf, isHiddenCount } from './find'

/** one action on the diagram element `id` is or is in; returns what to select next */
function act(id: string, action: DiagramAction): string | undefined {
  let next: string | undefined
  editor.mapDocument((d) => {
    next = smartArtAction(d, editor.pageIndex, id, action)
  })
  return next
}

/** the SmartArt node panel: one action, one undo step */
export function editSmartArt(id: string, action: DiagramAction): void {
  const next = act(id, action)
  if (next) editor.select([next])
}

const MOVES = {
  ArrowUp: 'moveUp',
  ArrowDown: 'moveDown',
  ArrowLeft: 'promote',
  ArrowRight: 'demote',
} as const

/** a mind map's and a flowchart's keys (docs/spec/diagrams.md, Editing) */
diagramNode.key = (id, e, typing = false) => {
  const hit = graphNodeOf(editor.page.elements, id)
  if (!hit || hit.group.locked || e.ctrlKey || e.metaKey) return false
  const { group, nodeId } = hit
  if (isHiddenCount(group, id)) {
    if (e.key === 'Enter' || e.key === 'F2') editSmartArt(id, 'expand')
    // the others would type over the number or delete it
    else if (e.key.length > 1 && e.key !== 'Delete' && e.key !== 'Backspace') return false
    return true
  }
  const label = group.diagramParts?.[id] !== nodeId
  const textId = label ? id : nodeTextIds(group)[nodeId]
  if (!typing && !label) {
    if (e.altKey && !e.shiftKey && e.key === 'Enter') return carry(group, nodeId, id)
    const carried = !e.altKey && carryKey(id, e.key)
    if (carried) {
      if (carried !== true) editSmartArt(id, carried)
      return true
    }
  }
  // by its place too: on a Mac the key types another sign with Alt; some keyboards type . with Shift
  const period = e.key === '.' || (e.code === 'Period' && !e.shiftKey)
  if (e.altKey && period && !typing && !label) {
    const { diagram } = group
    const node = diagram.nodes.find((n) => n.id === nodeId)
    const action = node?.collapsed ? 'expand' : 'collapse'
    if (canApplyAction(diagram, nodeId, action)) editSmartArt(id, action)
    return true
  }
  if (e.shiftKey) return false
  if (e.altKey) {
    let move = Object.hasOwn(MOVES, e.key) ? MOVES[e.key as keyof typeof MOVES] : undefined
    if (!move || typing || label) return false
    // a right-to-left drawing grows to the left
    if (isRightToLeft(group.diagram))
      move = move === 'promote' ? 'demote' : move === 'demote' ? 'promote' : move
    editSmartArt(id, move)
    return true
  }
  switch (e.key) {
    case 'F2':
      if (typing || !textId) return false
      editor.startTextEdit(textId)
      return true
    case 'Delete':
    case 'Backspace':
      // a label is an element of its own; the only top node goes with its diagram
      if (typing || label) return false
      if (canApplyAction(group.diagram, nodeId, 'remove')) editSmartArt(id, 'remove')
      else deleteWithUndo([group.id])
      return true
    case 'Tab':
    case 'Enter': {
      if (label) {
        if (typing) editor.stopTextEdit()
        else if (e.key === 'Enter') editor.startTextEdit(id)
        else return false
        return true
      }
      if (typing) {
        editor.stopTextEdit()
        // a new node left empty is gone again: its key added nothing
        if (!findElement(editor.page, id)) return true
      }
      const root = group.diagram.layout === 'mind-map' && group.diagram.nodes[0]!.id === nodeId
      // one step with the typing, as a shape's text (components/actions.ts, typeInShape)
      editor.beginGesture()
      const next = act(id, e.key === 'Tab' || root ? 'addChild' : 'add')
      if (next) editor.startTextEdit(next)
      return true
    }
  }
  return false
}

diagramNode.drag = (e, id, root) => dragBranch(e, id, root, (action) => editSmartArt(id, action))

/** the text typed into `id` may turn a diagram of the other layouts round; a file's own drawing
 * stays */
function turnTyped(id: string): void {
  const typed = (elements: CanvasElement[]) => {
    const group = diagramOf(elements, id)?.group
    if (!group?.diagramParts) return null
    const diagram = syncDiagramText(group)
    return isRightToLeft(diagram) === isRightToLeft(group.diagram) ? null : { group, diagram }
  }
  if (!typed(editor.page.elements)) return
  editor.mapDocument((d) => {
    const { group, diagram } = typed(d.pages[editor.pageIndex]!.elements)!
    redrawDiagram(group, diagram, graphLook(d, editor.pageIndex))
  })
}

/** the boxes take the size of the text typed, in the edit's own step */
diagramNode.leftText = (id) => {
  const hit = graphNodeOf(editor.page.elements, id)
  if (!hit) {
    turnTyped(id)
    return false
  }
  // nothing typed: no step, and Redo stays
  if (JSON.stringify(syncDiagramText(hit.group)) === JSON.stringify(hit.group.diagram)) return true
  editor.mapDocument((d) => {
    const { group, nodeId } = graphNodeOf(d.pages[editor.pageIndex]!.elements, id)!
    const text = findElement(editor.page, nodeTextIds(group)[nodeId] ?? '')
    if (text?.type === 'text')
      editDiagram(
        group,
        { op: 'setText', id: nodeId, text: text.text },
        graphLook(d, editor.pageIndex),
      )
  })
  return true
}
