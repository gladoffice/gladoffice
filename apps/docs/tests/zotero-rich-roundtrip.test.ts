// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { Editor } from '@tiptap/core'
import { buildBlankDocx, parseDocx, saveDocx } from '@gladoffice/docx-engine'
import { describe, expect, it } from 'vitest'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'

describe('Zotero rich bibliography DOCX round-trip', () => {
  it('keeps rich runs, hanging indents, and one field across paragraphs', async () => {
    const parsed = await parseDocx(await buildBlankDocx())
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: blocksToPmDoc(parsed.blocks) as never,
    })

    try {
      const { schema } = editor
      const field = (fieldPart: string) =>
        schema.marks.instrField.create({
          instr: 'ADDIN ZOTERO_BIBL {} CSL_BIBLIOGRAPHY',
          fieldId: 1,
          fieldPart,
        })
      const style = (attrs: Record<string, string>) => schema.marks.docTextStyle.create(attrs)
      const paragraph = editor.state.doc.child(0).type
      const hanging = { indentLeft: 720, indentFirstLine: -360 }
      const nodes = [
        paragraph.create(hanging, [
          schema.text('Alpha ', [field('begin')]),
          schema.text('Journal', [field('inside'), schema.marks.italic.create()]),
          schema.text(' ', [field('inside')]),
          schema.text('2', [field('inside'), style({ vertAlign: 'superscript' })]),
          schema.text(' ', [field('inside')]),
          schema.text('Press', [field('inside'), style({ caps: 'small' })]),
        ]),
        paragraph.create(hanging, schema.text('Beta', [field('end')])),
      ]
      editor.view.dispatch(editor.state.tr.replaceWith(0, editor.state.doc.content.size, nodes))

      const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
      const reopened = await parseDocx(await saveDocx(parsed, plan.saveBlocks))
      const blocks = reopened.blocks.filter((block) => !block.hidden)
      expect(blocks).toHaveLength(2)
      expect(blocks.map((block) => block.format)).toEqual([
        expect.objectContaining({ indentLeft: 720, indentFirstLine: -360 }),
        expect.objectContaining({ indentLeft: 720, indentFirstLine: -360 }),
      ])
      const runs = blocks.flatMap((block) => block.runs ?? [])
      expect(runs.find((run) => run.text === 'Journal')?.italic).toBe(true)
      expect(runs.find((run) => run.text === '2')?.vertAlign).toBe('superscript')
      expect(runs.find((run) => run.text === 'Press')?.caps).toBe('small')
      expect(new Set(runs.map((run) => run.zoteroFieldId)).size).toBe(1)
      expect(runs[0].zoteroFieldPart).toBe('begin')
      expect(runs[runs.length - 1].zoteroFieldPart).toBe('end')
    } finally {
      editor.destroy()
    }
  })
})
