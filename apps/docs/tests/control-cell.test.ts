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

/** a list in a cell: only a rebuilt row can write it */
const LIST = { kind: 'bullet', numId: '1', ilvl: 0 }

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

  const ROW =
    '<w:tr w:rsidR="00AA0001"><w:trPr><w:cantSplit/></w:trPr><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr>' +
    '<w:sdt><w:sdtPr><w:alias w:val="City"/></w:sdtPr><w:sdtContent>' +
    '<w:p w:rsidR="00AA0002"><w:proofErr w:type="spellStart"/><w:r><w:t>Leeds</w:t></w:r></w:p></w:sdtContent></w:sdt>' +
    '<w:p w:rsidR="00AA0003"><w:pPr><w:keepNext/></w:pPr><w:bookmarkStart w:id="7" w:name="here"/>' +
    '<w:r w:rsidR="00AA0004"><w:t>Site</w:t></w:r><w:bookmarkEnd w:id="7"/></w:p></w:tc></w:tr>'
  const TWO_ROWS = BODY.replace('</w:tr>', `</w:tr>${ROW}`)
  const rowOf = (xml: string) =>
    /<w:tr w:rsidR="00AA0001">.*?<\/w:tr>/s.exec(xml)![0].replace(/ w14:paraId="[^"]*"/g, '')
  const attr = (editor: Editor, at: number, attrs: object, type?: string) =>
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(at, type ? editor.schema.nodes[type] : undefined, {
        ...editor.state.doc.nodeAt(at)!.attrs,
        ...attrs,
      }),
    )
  const deleteFirstRow = (editor: Editor) => {
    const table = editor.state.doc.firstChild!
    editor.view.dispatch(editor.state.tr.delete(1, 1 + table.firstChild!.nodeSize))
  }

  it('a paragraph setting changed in a cell changes that setting only', async () => {
    const { editor, textAt, save } = await open(TWO_ROWS)
    attr(editor, textAt('Site') - 1, { align: 'center', spaceAfter: 120 })
    expect(rowOf(await save())).toBe(
      ROW.replace('<w:keepNext/>', '<w:keepNext/><w:spacing w:after="120"/><w:jc w:val="center"/>'),
    )
  })

  // left and right in w:jc are the start and the end of a right-to-left line
  it.each([
    [{ bidi: true }, '<w:bidi/>'],
    [{ bidi: true, align: 'left' }, '<w:bidi/><w:jc w:val="right"/>'],
  ])('a paragraph turned right to left in a cell keeps the row (%o)', async (attrs, xml) => {
    const { editor, textAt, save } = await open(TWO_ROWS)
    attr(editor, textAt('Site') - 1, attrs)
    expect(rowOf(await save())).toBe(ROW.replace('<w:keepNext/>', `<w:keepNext/>${xml}`))
  })

  it('a row edited while another is deleted keeps its control and its bytes', async () => {
    const { editor, textAt, save } = await open(TWO_ROWS)
    attr(editor, textAt('Site') - 1, { align: 'center' })
    editor.view.dispatch(editor.state.tr.insertText('North ', textAt('Leeds')))
    deleteFirstRow(editor)
    const xml = await save()
    expect(xml).not.toContain('Alice')
    expect(rowOf(xml)).toBe(
      ROW.replace('<w:keepNext/>', '<w:keepNext/><w:jc w:val="center"/>').replace(
        '<w:t>Leeds',
        '<w:t>North Leeds',
      ),
    )
  })

  it('a row written again without its controls refuses the save, also beside a deleted row', async () => {
    const one = await open()
    attr(one.editor, one.textAt('Notes') - 1, LIST, 'docListItem')
    await expect(one.save()).rejects.toThrow(t('appDocsCellControlMoved'))
    const two = await open(TWO_ROWS)
    attr(two.editor, two.textAt('Site') - 1, LIST, 'docListItem')
    deleteFirstRow(two.editor)
    await expect(two.save()).rejects.toThrow(t('appDocsCellControlMoved'))
  })

  it('a control around rows never refuses a rebuilt row', async () => {
    const { editor, textAt, save } = await open(SECTION_BODY)
    attr(editor, textAt('Item') - 1, LIST, 'docListItem')
    expect(await save()).toContain('Item')
  })

  it("a row written again has the upper cell's format change in the upper cell only", async () => {
    const change = `<w:tcPrChange w:id="8" w:author="Ann" w:date="2026-01-01T00:00:00Z"><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr></w:tcPrChange>`
    const cell = (tcPr: string, text: string) =>
      `<w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/>${tcPr}</w:tcPr><w:p>${text && `<w:r><w:t>${text}</w:t></w:r>`}</w:p></w:tc>`
    const { editor, textAt, save } = await open(
      `<w:tbl><w:tblGrid><w:gridCol w:w="4000"/><w:gridCol w:w="4000"/></w:tblGrid><w:tr>${cell(`<w:vMerge w:val="restart"/>${change}`, 'Upper')}${cell('', 'One')}</w:tr><w:tr>${cell('<w:vMerge/>', '')}${cell('', 'Two')}</w:tr></w:tbl><w:p/>`,
    )
    attr(editor, textAt('Two') - 1, LIST, 'docListItem')
    const xml = await save()
    expect(xml.slice(xml.indexOf('</w:tr>'))).toContain('<w:vMerge/>')
    expect(xml.match(/<w:tcPrChange /g)).toHaveLength(1)
  })
})
