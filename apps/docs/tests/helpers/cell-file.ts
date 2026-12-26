// SPDX-License-Identifier: Apache-2.0
// A file with a table, opened in the editor and saved: what stands in its cells, for the tests of
// their save.
import { Editor } from '@tiptap/core'
import { addRowAfter } from '@tiptap/pm/tables'
import { parseDocx, saveDocx } from '@gladoffice/docx-engine'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import JSZip from 'jszip'
import { expect } from 'vitest'
import { buildDocx } from '../../../../packages/docx-engine/tests/helpers/build-docx'

export const run = (text: string) => `<w:r><w:t>${text}</w:t></w:r>`
export const p = (content = '') => `<w:p>${content}</w:p>`
export const table = (...cells: string[]) =>
  '<w:tbl><w:tblPr/><w:tblGrid>' +
  cells.map(() => '<w:gridCol w:w="900"/>').join('') +
  `</w:tblGrid><w:tr>${cells.map((cell) => `<w:tc>${cell}</w:tc>`).join('')}</w:tr></w:tbl>`
export const control = (content: string) =>
  `<w:sdt><w:sdtPr><w:id w:val="5"/></w:sdtPr><w:sdtContent>${content}</w:sdtContent></w:sdt>`
export const floating = (uri: string, graphic: string) =>
  '<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="5" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">' +
  '<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH>' +
  '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="300000" cy="300000"/>' +
  `<wp:wrapSquare wrapText="bothSides"/><wp:docPr id="9" name="B"/><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri="${uri}">${graphic}</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`
export const SHAPE =
  '<a:xfrm><a:off x="0" y="0"/><a:ext cx="300000" cy="300000"/></a:xfrm><a:prstGeom prst="rect"/>'
export const PICTURE = floating(
  'http://schemas.openxmlformats.org/drawingml/2006/picture',
  '<pic:pic><pic:nvPicPr><pic:cNvPr id="7" name="P"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId10"/>' +
    `<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr>${SHAPE}</pic:spPr></pic:pic>`,
)
export const WPS = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape'
export const box = (text: string) =>
  floating(
    WPS,
    `<wps:wsp xmlns:wps="${WPS}"><wps:cNvSpPr txBox="1"/><wps:spPr>${SHAPE}</wps:spPr><wps:txbx><w:txbxContent>${p(run(text))}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>`,
  )
export const CHART = (place: (uri: string, graphic: string) => string) =>
  place(
    'http://schemas.openxmlformats.org/drawingml/2006/chart',
    '<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId30"/>',
  )
export const inLine = (uri: string, graphic: string) =>
  `<w:r><w:drawing><wp:inline><wp:extent cx="300000" cy="300000"/><wp:docPr id="8" name="C"/><a:graphic><a:graphicData uri="${uri}">${graphic}</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
export const NEIGHBOUR = p(run('Other') + box('Beside'))

export async function open(cell: string) {
  const bodyXml = table(cell, NEIGHBOUR) + p(run('End'))
  const file = await edit(await buildDocx({ bodyXml, withImage: true }))
  const save = async () => {
    const saved = await file.save()
    // the cell beside it keeps its bytes
    expect(saved.xml).toContain(`<w:tc>${NEIGHBOUR}</w:tc>`)
    return saved
  }
  return { ...file, save }
}

export async function edit(bytes: Uint8Array) {
  const parsed = await parseDocx(bytes)
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  /** the positions of the nodes of a type, in the document's order */
  const at = (type: string) => {
    const found: number[] = []
    editor.state.doc.descendants((node, pos) => void (node.type.name === type && found.push(pos)))
    return found
  }
  const drop = (pos: number) => editor.view.dispatch(editor.state.tr.delete(pos, pos + 1))
  const addRow = () => {
    editor.commands.setTextSelection(at('docParagraph')[0]! + 1)
    addRowAfter(editor.state, editor.view.dispatch)
  }
  const save = async () => {
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    const bytes = await saveDocx(parsed, plan.saveBlocks)
    const zip = await JSZip.loadAsync(bytes)
    const xml = await zip.file('word/document.xml')!.async('string')
    return {
      bytes,
      xml,
      cell: xml.slice(xml.indexOf('<w:body>'), xml.indexOf(`<w:tc>${NEIGHBOUR}`)),
      files: Object.keys(zip.files),
    }
  }
  return { editor, at, drop, addRow, save }
}
export const inner = (text: string) => table(p(run(text)))
