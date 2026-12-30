// SPDX-License-Identifier: Apache-2.0
/** A MathType equation number is a field shown as its label: editing beside it keeps the field. */
import { Editor } from '@tiptap/core'
import { parseDocx } from '@gladoffice/docx-engine'
import { expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'

const instr = (text: string) => `<w:r><w:instrText xml:space="preserve">${text}</w:instrText></w:r>`
const FIELD =
  '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
  `${instr(' MACROBUTTON MTPlaceRef (5)')}<w:r><w:fldChar w:fldCharType="end"/></w:r>`

it('keeps a MathType number in a paragraph whose text is edited', async () => {
  const parsed = await parseDocx(
    await buildDocx({
      bodyXml: `<w:p><w:r><w:t xml:space="preserve">see </w:t></w:r>${FIELD}</w:p>`,
    }),
  )
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  expect(editor.view.dom.textContent).toContain('(5)')
  expect(editor.getText()).toContain('see (5)')
  expect(pmDocToSavePlan(editor.state.doc.toJSON() as PmNode, parsed.blocks).changedCount).toBe(0)

  editor.view.dispatch(editor.state.tr.insertText('Now ', 1))
  const plan = pmDocToSavePlan(editor.state.doc.toJSON() as PmNode, parsed.blocks)
  const saved = plan.saveBlocks[0] as { block?: { runs: { mathTypeFieldXml?: string }[] } }
  expect(saved.block?.runs.some((run) => run.mathTypeFieldXml === FIELD)).toBe(true)
  editor.destroy()
})
