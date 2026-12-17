// SPDX-License-Identifier: Apache-2.0
// A content control inside a table cell is never dropped silently
// (docs/spec/docs-source-roundtrip.md): edits the cell patch writes keep it, and a change that
// would build the row again without it refuses the save.
import { Editor } from '@tiptap/core'
import { parseDocx, saveDocx } from '@gladoffice/docx-engine'
import JSZip from 'jszip'
import { afterEach, describe, expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { t } from '@gladoffice/docs-core/i18n/locale'

const BODY =
  '<w:tbl><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc>' +
  '<w:sdt><w:sdtPr><w:alias w:val="Customer"/></w:sdtPr><w:sdtContent>' +
  '<w:p><w:r><w:t>Alice</w:t></w:r></w:p></w:sdtContent></w:sdt>' +
  '<w:p><w:r><w:t>Notes</w:t></w:r></w:p>' +
  '</w:tc></w:tr></w:tbl><w:p/>'

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
})

/** a repeating section: the control is around the row, no cell holds one */
const SECTION_BODY =
  '<w:tbl><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid>' +
  '<w:sdt><w:sdtPr><w:alias w:val="Items"/></w:sdtPr><w:sdtContent>' +
  '<w:tr><w:tc><w:p><w:r><w:t>Item</w:t></w:r></w:p></w:tc></w:tr>' +
  '</w:sdtContent></w:sdt></w:tbl><w:p/>'

async function open(bodyXml = BODY) {
  const parsed = await parseDocx(await buildDocx({ bodyXml }))
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  editors.push(editor)
  const textAt = (text: string) => {
    let at = -1
    editor.state.doc.descendants((node, pos) => {
      if (at < 0 && node.isText && node.text === text) at = pos
    })
    return at
  }
  const save = async () => {
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    const saved = await saveDocx(parsed, plan.saveBlocks)
    return (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
  }
  return { editor, textAt, save }
}

describe('a table cell holding a content control', () => {
  it('typing and Enter in a cell holding a content control keep the control', async () => {
    const { editor, textAt, save } = await open()
    editor.view.dispatch(editor.state.tr.insertText('Jane ', textAt('Alice')))
    editor.commands.setTextSelection(textAt('Notes') + 2)
    editor.commands.splitBlock()
    const xml = await save()
    expect(xml).toContain('<w:alias w:val="Customer"/>')
    expect(xml).toMatch(/<w:sdtContent><w:p\b[^>]*>(?:(?!<\/w:p>).)*Jane Alice/s)
  })

  it('a row written again without its controls refuses the save', async () => {
    const { editor, textAt, save } = await open()
    // a paragraph format change in the cell: only a rebuilt row can write it
    const at = textAt('Notes') - 1
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(at, undefined, {
        ...editor.state.doc.nodeAt(at)!.attrs,
        align: 'center',
      }),
    )
    await expect(save()).rejects.toThrow(t('appDocsCellControlMoved'))
  })

  it('a control around rows never refuses a rebuilt row', async () => {
    const { editor, textAt, save } = await open(SECTION_BODY)
    const at = textAt('Item') - 1
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(at, undefined, {
        ...editor.state.doc.nodeAt(at)!.attrs,
        align: 'center',
      }),
    )
    expect(await save()).toContain('Item')
  })
})
