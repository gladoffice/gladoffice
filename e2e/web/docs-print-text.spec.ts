// SPDX-License-Identifier: Apache-2.0
// Every word of a document stands on one sheet of Print and Export PDF, once
// (docs/spec/docs-pdf-export.md, Sheets of a document with several page widths). Five small
// documents; tools/docs-fidelity/print-text.mjs reads a corpus with the same reader.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { buildDocx, TINY_PNG_BASE64 } from '../../packages/docx-engine/tests/helpers/build-docx'
import { readPrintedText } from '../../tools/docs-fidelity/printed-text.mjs'
import { dropFile, editor, fallbackFileApis } from './helpers'

test.slow()

const EMU = 9525
const p = (text: string, pPr = '', before = '') =>
  `<w:p><w:pPr>${pPr}</w:pPr>${before}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`
const lines = (tag: string, count: number) =>
  Array.from({ length: count }, (_, i) => p(`${tag} line ${i + 1} must stand on a page.`)).join('')
const LONG = 'Words that wrap beside the float, so that their height tells its room. '.repeat(6)

const sectPr = (landscape: boolean) =>
  `<w:sectPr><w:pgSz ${landscape ? 'w:w="16838" w:h="11906" w:orient="landscape"' : 'w:w="11906" w:h="16838"'}/>` +
  '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>'

let drawings = 0
/** A floating drawing: at `x` in the column, or at the column's right edge. */
function anchor(
  uri: string,
  body: string,
  wrap: string,
  w: number,
  h: number,
  x: number | 'right',
) {
  drawings += 1
  const place =
    x === 'right' ? '<wp:align>right</wp:align>' : `<wp:posOffset>${x * EMU}</wp:posOffset>`
  return (
    '<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" ' +
    `relativeHeight="${drawings}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">` +
    `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column">${place}</wp:positionH>` +
    `<wp:positionV relativeFrom="paragraph"><wp:posOffset>${20 * EMU}</wp:posOffset></wp:positionV>` +
    `<wp:extent cx="${w * EMU}" cy="${h * EMU}"/><wp:${wrap}/>` +
    `<wp:docPr id="${drawings}" name="Drawing ${drawings}"/><a:graphic><a:graphicData uri="${uri}">` +
    `${body}</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`
  )
}
const shape = (w: number, h: number) =>
  `<a:xfrm><a:off x="0" y="0"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></a:xfrm>` +
  '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'
const picture = (w: number, h: number, x: number | 'right') =>
  anchor(
    'http://schemas.openxmlformats.org/drawingml/2006/picture',
    '<pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="p"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill>' +
      '<a:blip r:embed="rIdPic"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
      `<pic:spPr>${shape(w, h)}</pic:spPr></pic:pic>`,
    'wrapSquare wrapText="bothSides"',
    w,
    h,
    x,
  )
const textBox = (text: string, w: number, h: number, x: number) =>
  anchor(
    'http://schemas.microsoft.com/office/word/2010/wordprocessingShape',
    `<wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr>${shape(w, h)}</wps:spPr>` +
      `<wps:txbx><w:txbxContent>${p(text)}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>`,
    'wrapNone',
    w,
    h,
    x,
  )
const table = (tag: string, rows: number, width: number, place: string) => {
  const cell = (row: number, col: string) =>
    `<w:tc><w:tcPr><w:tcW w:w="${width / 2}" w:type="dxa"/></w:tcPr>${p(`${tag} ${row} ${col}`)}</w:tc>`
  const body = Array.from({ length: rows }, (_, i) => `<w:tr>${cell(i, 'a')}${cell(i, 'b')}</w:tr>`)
  return (
    `<w:tbl><w:tblPr>${place}<w:tblW w:w="${width}" w:type="dxa"/></w:tblPr><w:tblGrid>` +
    `<w:gridCol w:w="${width / 2}"/><w:gridCol w:w="${width / 2}"/></w:tblGrid>${body.join('')}</w:tbl>`
  )
}
const frame = (tag: string) =>
  p(
    `${tag} framed words`,
    '<w:framePr w:w="3000" w:h="1800" w:hRule="exact" w:hSpace="180" w:wrap="around" ' +
      'w:vAnchor="text" w:hAnchor="margin" w:xAlign="right" w:y="1"/>',
  )
const floatRight =
  '<w:tblpPr w:leftFromText="180" w:rightFromText="180" w:vertAnchor="text" ' +
  'w:horzAnchor="margin" w:tblpX="5026" w:tblpY="1"/>'

/** What stands in each portrait section, and the element whose right edge is the column's. */
const KINDS: Record<string, { body: (tag: string) => string; right?: string }> = {
  'a text box beside a picture that hangs from the paragraph before': {
    body: (tag) =>
      p(`${tag} The picture hangs here.`, '', picture(80, 100, 0)) +
      `<w:p>${textBox(`${tag} box`, 120, 60, 200)}</w:p>`,
  },
  'a picture at the right with text beside it': {
    body: (tag) => `<w:p>${picture(260, 200, 'right')}</w:p>` + p(`${tag} ${LONG}`),
    right: '.doc-protected[class*="-right"]',
  },
  'a frame at the right with text beside it': {
    body: (tag) => frame(tag) + p(`${tag} ${LONG}`),
    right: '.doc-para-frame-float',
  },
  'a floating table at the right with text beside it': {
    body: (tag) => table(`${tag} floating`, 6, 4000, floatRight) + p(`${tag} ${LONG}`),
    right: '.doc-table-float-right',
  },
  'a right-aligned table that runs over a page': {
    body: (tag) => table(`${tag} aligned`, 60, 4000, '<w:jc w:val="right"/>'),
    right: 'table.doc-table',
  },
}

async function openKind(page: Page, body: (tag: string) => string): Promise<FrameLocator> {
  const bytes = await buildDocx({
    bodyXml:
      lines('First', 3) +
      body('First') +
      lines('First again', 40) +
      `<w:p><w:pPr>${sectPr(false)}</w:pPr></w:p>` +
      lines('Wide', 30) +
      `<w:p><w:pPr>${sectPr(true)}</w:pPr></w:p>` +
      body('Last') +
      lines('Last again', 45),
    sectPrXml: sectPr(false),
    docRootExtraAttrs:
      'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"',
    extraRels:
      '<Relationship Id="rIdPic" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/p.png"/>',
    binaryParts: [
      {
        path: 'word/media/p.png',
        base64: TINY_PNG_BASE64,
        extension: 'png',
        contentType: 'image/png',
      },
    ],
  })
  await dropFile(
    page,
    'Widths.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const docs = await editor(page, 'docs')
  // the document's own editor comes first: a text box holds one of its own
  await expect(docs.locator('.editor-scroll .tiptap').first()).toContainText('Last again line 45')
  return docs
}

for (const [name, { body, right }] of Object.entries(KINDS)) {
  test(`Docs prints every word once in a document of two page widths: ${name}`, async ({
    page,
  }) => {
    await fallbackFileApis(page)
    await page.goto('/')
    const docs = await openKind(page, body)
    await docs.locator('.editor-scroll .tiptap').first().press('ControlOrMeta+p')
    // not toBeVisible: the print dialog hides the sheets it stands over
    await expect(docs.locator('.pv-page').first()).toBeAttached()
    const read = () => docs.locator('body').evaluate(readPrintedText)
    await expect
      .poll(async () => {
        const { missing, cut, doubled } = await read()
        return { missing, cut, doubled }
      })
      .toEqual({ missing: [], cut: [], doubled: [] })
    expect((await read()).words).toBeGreaterThan(700)

    if (right) {
      // the float ends where its own section's text column does, on the sheet
      const past = await docs
        .locator('.pv-page')
        .first()
        .evaluate((sheet, selector) => {
          const edge = (el: Element) => el.getBoundingClientRect().right
          return edge(sheet.querySelector(selector)!) - (edge(sheet) - 96)
        }, `.pv-content > ${right}`)
      expect(Math.abs(past)).toBeLessThan(8)
    }
  })
}
