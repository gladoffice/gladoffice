// SPDX-License-Identifier: Apache-2.0
// insert_smart_art and edit_smart_art (docs/spec/smartart.md, Editing in Docs): a SmartArt
// block from an outline, and diagram-core's node ops on one, in order, all or nothing.
import type { Editor } from '@tiptap/core'
import {
  checkDiagramOp,
  createDiagram,
  diagramFromText,
  DIAGRAM_LAYOUTS,
  DiagramOpError,
  notUnderstood,
  sampleDiagram,
  type Diagram,
  type DiagramLayout,
} from '@gladoffice/diagram-core'
import type { AgentToolCall } from '../../shared/ipc'
import { t } from '../../i18n/locale'
import { editSmartArtAttrs, newSmartArtAttrs, smartArtOutline } from '../../editor/smartart'
import { diagramOfAttrs } from '../../editor/smartart-attrs'
import { blockNumber } from '../block-numbers'
import { blockRangePositions } from '../protocol'
import type { ToolExecution } from '../tools'
import { fail } from './tool-helpers'

/** what a Mermaid outline says that the diagram does not have, for the result's text */
const leftOut = (outline: unknown) => {
  const left = typeof outline === 'string' ? notUnderstood(outline) : []
  return left.length ? `\nLeft out of the Mermaid text: ${left.join('; ')}` : ''
}

/** `cursorIndex`: the block an insert without afterBlockIndex goes after */
export function runSmartArtTool(
  editor: Editor,
  call: AgentToolCall,
  cursorIndex: number,
  columnPx: (blockIndex: number) => number | undefined,
): ToolExecution {
  switch (call.name) {
    case 'insert_smart_art': {
      const layout = String(call.input.layout ?? '') as DiagramLayout
      if (!DIAGRAM_LAYOUTS.includes(layout))
        return fail(t('aiSumSmartArt'), `layout must be one of ${DIAGRAM_LAYOUTS.join('/')}`)
      const items = Array.isArray(call.input.items)
        ? (call.input.items as ReadonlyArray<{ text?: unknown; level?: unknown } | null>)
        : []
      const count = editor.state.doc.childCount
      const after =
        call.input.afterBlockIndex === undefined
          ? cursorIndex
          : Math.min(Math.max(Number(call.input.afterBlockIndex), -1), count - 1)
      if (!Number.isInteger(after)) return fail(t('aiSumSmartArt'), 'invalid afterBlockIndex')
      const { outline } = call.input
      let written: Diagram | undefined
      try {
        if (typeof outline === 'string') written = diagramFromText(layout, outline)
      } catch (e) {
        if (!(e instanceof DiagramOpError)) throw e
        return fail(t('aiSumSmartArt'), e.message)
      }
      const attrs = newSmartArtAttrs(
        written
          ? written
          : items.length
            ? // createDiagram normalizes: a first level above 0 or a skipped level names no parent
              createDiagram(
                layout,
                items.map((i) => String(i?.text ?? '')),
                items.map((i) => Math.max(0, Math.floor(Number(i?.level) || 0))),
              )
            : sampleDiagram(layout, 'Text'),
        editor,
        columnPx(Math.max(0, after)),
      )
      const { to } = blockRangePositions(editor, after, after)
      editor.chain().insertContentAt(to, { type: 'docProtected', attrs }).run()
      return {
        output: `Inserted a ${attrs.genDiagram.layout} SmartArt diagram at block ${blockNumber(editor.state.doc, after + 1)}: ${smartArtOutline(attrs.genDiagram)}${leftOut(outline)}`,
        mutated: true,
        summary: t('aiSumSmartArt'),
      }
    }

    case 'edit_smart_art': {
      const idx = Number(call.input.blockIndex)
      if (!Number.isInteger(idx) || idx < 0 || idx >= editor.state.doc.childCount)
        return fail(t('aiSumSmartArt'), 'blockIndex invalid or out of range')
      const node = editor.state.doc.child(idx)
      let attrs: Record<string, unknown> = { ...node.attrs }
      if (node.type.name !== 'docProtected' || !diagramOfAttrs(attrs))
        return fail(
          t('aiSumSmartArt'),
          `block ${blockNumber(editor.state.doc, idx)} is not a SmartArt diagram with an outline`,
        )
      const ops: unknown[] = Array.isArray(call.input.ops) ? call.input.ops : []
      for (const op of ops) {
        try {
          attrs = editSmartArtAttrs(attrs, checkDiagramOp(op), editor)!
        } catch (e) {
          if (!(e instanceof DiagramOpError)) throw e
          return fail(t('aiSumSmartArt'), `${JSON.stringify(op)}: ${e.message}`)
        }
      }
      const { from } = blockRangePositions(editor, idx, idx)
      editor.view.dispatch(editor.state.tr.setNodeMarkup(from, undefined, attrs))
      return {
        output: `Updated SmartArt block ${blockNumber(editor.state.doc, idx)}: ${smartArtOutline(diagramOfAttrs(attrs)!)}${ops
          .map((op) => {
            const { op: name, text } = (op ?? {}) as { op?: unknown; text?: unknown }
            return name === 'setOutline' ? leftOut(text) : ''
          })
          .join('')}`,
        mutated: true,
        summary: t('aiSumSmartArt'),
      }
    }
  }
  return fail(t('aiSumSmartArt'), `unknown tool ${call.name}`)
}
