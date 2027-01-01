// SPDX-License-Identifier: Apache-2.0
// The Docs PDF's tags, what a screen reader walks (docs/spec/document-accessibility.md, Part B).
import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  type PDFRawStream,
  PDFRef,
} from 'pdf-lib'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { writeDocInfo } from '../../packages/ooxml-repair/src/doc-info-write'
import { dropFile, editor, fallbackFileApis } from './helpers'

const p = (text: string, props = '') =>
  `<w:p><w:pPr>${props}</w:pPr><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`
const item = (text: string, num: number) =>
  p(text, `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${num}"/></w:numPr>`)
const row = (cells: string[], props = '') =>
  `<w:tr>${props}${cells.map((text) => `<w:tc>${p(text)}</w:tc>`).join('')}</w:tr>`
const picture = (props: string, inner = '') =>
  `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="914400" cy="914400"/><wp:docPr id="1" name="Picture"${props}>${inner}</wp:docPr>` +
  '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="a.png"/><pic:cNvPicPr/></pic:nvPicPr>' +
  '<pic:blipFill><a:blip r:embed="rId10"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm>' +
  '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
const decorative =
  '<a:extLst><a:ext uri="{C183D7F6-B498-43B3-948B-1728B52AA6E4}"><adec:decorative xmlns:adec="http://schemas.microsoft.com/office/drawing/2017/decorative" val="1"/></a:ext></a:extLst>'

const name = (key: string) => PDFName.of(key)

/** each element with its children, its alternative text or own words, and its cell's scope */
function tree(pdf: PDFDocument, ref: PDFRef, depth = 0): string[] {
  const element = pdf.context.lookup(ref, PDFDict)
  const text = (key: string) => element.lookupMaybe(name(key), PDFHexString)?.decodeText()
  const said = text('Alt') ?? text('ActualText')
  const scope = element.lookupMaybe(name('A'), PDFDict)?.get(name('Scope'))
  const held = element.lookup(name('K'))
  // an empty cell has none
  const kids = held instanceof PDFArray ? held.asArray() : [element.get(name('K'))]
  const own = `${' '.repeat(depth)}${String(element.get(name('S'))).slice(1)}`
  return [
    own + (said ? ` "${said}"` : '') + (scope ? ` ${String(scope).slice(1)}` : ''),
    ...kids.flatMap((kid) => (kid instanceof PDFRef ? tree(pdf, kid, depth + 1) : [])),
  ]
}

test('Export PDF tags headings, lists, tables, pictures and links in reading order', async ({
  page,
}) => {
  test.slow()
  await fallbackFileApis(page)
  await page.goto('/')
  const plain = await buildDocx({
    headerXml: p('Page header'),
    withNumbering: true,
    withImage: true,
    bodyXml:
      p('Report', '<w:pStyle w:val="Heading1"/>') +
      '<w:p><w:r><w:t xml:space="preserve">Half is </w:t></w:r><m:oMath><m:f><m:num><m:r><m:t>1</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f></m:oMath></w:p>' +
      item('First', 2) +
      // the link is found before the list is read, and must not move its item
      '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr></w:pPr><w:hyperlink r:id="costs"><w:r><w:t>the costs</w:t></w:r></w:hyperlink></w:p>' +
      item('Third', 2) +
      p('Between the lists') +
      item('Point', 1) +
      picture(' descr="The lake in spring"') +
      picture('', decorative) +
      `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="2500"/><w:gridCol w:w="2500"/></w:tblGrid>` +
      row(['Item', 'Price'], '<w:trPr><w:tblHeader/></w:trPr>') +
      row(['', 'no name']) +
      Array.from({ length: 59 }, (_, i) => row([`Thing ${i}`, String(i)])).join('') +
      '</w:tbl>' +
      p('The end'),
    extraRels:
      '<Relationship Id="costs" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.org/costs" TargetMode="External"/>',
  })
  const info = { title: 'Costs & prices', language: ['en-GB'] }
  const bytes = await writeDocInfo(new Uint8Array(plain), 'docx', info, true)
  await dropFile(
    page,
    'Tagged.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  await expect(frame.locator('.editor-scroll .tiptap')).toContainText('The end')
  const next = page.waitForEvent('download', { timeout: 150_000 })
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: 'Export PDF', exact: true }).click()
  const pdf = await PDFDocument.load(await readFile((await (await next).path())!))

  expect(pdf.getPageCount()).toBeGreaterThan(1)
  const root = pdf.catalog.lookup(name('StructTreeRoot'), PDFDict)
  const found = tree(pdf, root.get(name('K')) as PDFRef)
  // one table over the pages, its header row said once
  expect(found.filter((line) => line === '  TR')).toHaveLength(61)
  expect(found.filter((line) => line === ' Table')).toHaveLength(1)
  // down to the table's second row, and the last paragraph
  expect([...found.slice(0, 28), found.at(-1)]).toEqual([
    'Document',
    ' H1',
    ' P',
    '  Formula "1/2"',
    ' L',
    '  LI',
    // this numbering names no start, which counts from 0
    '   Lbl "0."',
    '   LBody',
    '  LI',
    '   Lbl "1."',
    '   LBody',
    '    Link',
    '  LI',
    '   Lbl "2."',
    '   LBody',
    ' P',
    ' L',
    '  LI',
    '   Lbl "•"',
    '   LBody',
    ' Figure "The lake in spring"',
    ' Table',
    '  TR',
    '   TH Column',
    '   TH Column',
    '  TR',
    '   TD',
    '   TD',
    ' P',
  ])
  expect(pdf.catalog.lookup(name('Lang'), PDFHexString).decodeText()).toBe('en-GB')
  // nothing is missing, so the file says that it keeps PDF/UA
  const metadata = pdf.catalog.lookup(name('Metadata')) as PDFRawStream
  const said = new TextDecoder().decode(metadata.contents)
  expect(said).toContain('>Costs &amp; prices</rdf:li>')
  expect(said).toContain('<pdfuaid:part>1</pdfuaid:part>')
})
