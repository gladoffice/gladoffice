// SPDX-License-Identifier: Apache-2.0
// The Docs PDF's bookmarks (docs/spec/docs-pdf-export.md, Bookmarks).
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, type PDFRef } from 'pdf-lib'
import { resolve } from 'node:path'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis, openFile, repoRoot } from './helpers'

async function exportPdf(page: Page, frame: FrameLocator): Promise<PDFDocument> {
  const next = page.waitForEvent('download', { timeout: 150_000 })
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: 'Export PDF', exact: true }).click()
  return PDFDocument.load(await readFile((await (await next).path())!))
}

const p = (text: string, props = '') =>
  `<w:p><w:pPr>${props}</w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`
const heading = (text: string, props = '') => p(text, `<w:pStyle w:val="Heading1"/>${props}`)
const link = (name: string) =>
  `<w:hyperlink r:id="${name}"><w:r><w:t>${name}</w:t></w:r></w:hyperlink>`
const pageBreak = '<w:r><w:br w:type="page"/></w:r>'
const section = (props = '') =>
  '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>' +
  `<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/>${props}</w:sectPr>`

test('Export PDF puts a bookmark and a link on the page that shows them', async ({ page }) => {
  test.slow()
  await fallbackFileApis(page)
  await page.goto('/')
  const names = ['first', 'behind', 'cell', 'column', 'upright']
  const bytes = await buildDocx({
    bodyXml:
      heading('Alpha') +
      `<w:p>${link('first')}</w:p><w:p>${pageBreak}</w:p>` +
      heading('Beta') +
      `<w:p>${link('behind')}</w:p>` +
      heading('Gamma', '<w:pageBreakBefore/>') +
      `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="5000"/></w:tblGrid><w:tr><w:tc><w:p>${link('cell')}</w:p></w:tc></w:tr></w:tbl>` +
      `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>${pageBreak}<w:r><w:t>Delta</w:t></w:r></w:p>` +
      `<w:p><w:pPr>${section()}</w:pPr></w:p>` +
      heading('Epsilon') +
      '<w:p><w:r><w:br w:type="column"/></w:r></w:p>' +
      heading('Zeta') +
      `<w:p>${link('column')}</w:p>` +
      `<w:p><w:pPr>${section('<w:cols w:num="2" w:space="720"/>')}</w:pPr></w:p>` +
      heading('Eta') +
      `<w:p>${link('upright')}</w:p><w:p>${pageBreak}</w:p>` +
      heading('Theta'),
    sectPrXml: section('<w:textDirection w:val="tbRl"/>'),
    extraRels: names
      .map(
        (name) =>
          `<Relationship Id="${name}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.org/${name}" TargetMode="External"/>`,
      )
      .join(''),
  })
  await dropFile(
    page,
    'Pages.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  await expect(frame.locator('.editor-scroll .tiptap')).toContainText('Theta')
  const pdf = await exportPdf(page, frame)
  const pages = pdf.getPages()
  const bookmarks: string[] = []
  const outlines = pdf.catalog.lookup(PDFName.of('Outlines'), PDFDict)
  for (let ref = outlines.get(PDFName.of('First')) as PDFRef | undefined; ref;) {
    const item = pdf.context.lookup(ref, PDFDict)
    const title = (item.lookup(PDFName.of('Title')) as PDFHexString).decodeText()
    const target = item.lookup(PDFName.of('Dest'), PDFArray).get(0)
    bookmarks.push(`${title} ${pages.findIndex((each) => each.ref === target) + 1}`)
    ref = item.get(PDFName.of('Next')) as PDFRef | undefined
  }
  expect(bookmarks).toEqual([
    'Alpha 1',
    'Beta 2',
    'Gamma 3',
    'Delta 4',
    'Epsilon 5',
    'Zeta 5',
    'Eta 6',
    'Theta 7',
  ])
  const links = pages.flatMap((each, i) =>
    (each.node.Annots()?.asArray() ?? []).map((ref) => {
      const action = pdf.context.lookup(ref, PDFDict).lookup(PDFName.of('A'), PDFDict)
      const uri = (action.get(PDFName.of('URI')) as PDFHexString).decodeText()
      return `${uri.split('/').at(-1)} ${i + 1}`
    }),
  )
  expect(links).toEqual(['first 1', 'behind 2', 'cell 3', 'column 5', 'upright 6'])
})

test('Export PDF writes bookmarks from the headings', async ({ page }) => {
  test.slow()
  await fallbackFileApis(page)
  await page.goto('/')
  await openFile(page, resolve(repoRoot, 'fixtures/docs/01-styles-headings.docx'))
  const frame = await editor(page, 'docs')
  await expect(frame.locator('.tiptap h1').first()).toHaveText('Executive summary')
  const pdf = await exportPdf(page, frame)
  const titles = (first: PDFRef | undefined, depth = 0): string[] => {
    const out: string[] = []
    for (let ref = first; ref;) {
      const item = pdf.context.lookup(ref, PDFDict)
      const title = (item.lookup(PDFName.of('Title')) as PDFHexString).decodeText()
      out.push(`${'  '.repeat(depth)}${title}`)
      out.push(...titles(item.get(PDFName.of('First')) as PDFRef | undefined, depth + 1))
      ref = item.get(PDFName.of('Next')) as PDFRef | undefined
    }
    return out
  }
  const outlines = pdf.catalog.lookup(PDFName.of('Outlines'), PDFDict)
  expect(titles(outlines.get(PDFName.of('First')) as PDFRef)).toEqual([
    'Executive summary',
    'Operations',
    '  Production output',
    '  Changeovers',
    '    Lessons from Leeds',
    '    Packaging lines',
    'People and safety',
    '  Training',
    'Outlook',
  ])
})
