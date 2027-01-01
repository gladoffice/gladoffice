// SPDX-License-Identifier: Apache-2.0
// The text of a box among its paragraph's words has the box's own format, never the paragraph's
// (docs/spec/docs-page-pieces.md, Words beside an anchored text box).
import { expect, test } from '@playwright/test'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis } from './helpers'

test.slow()

const run = (text: string, rPr = '') =>
  `<w:r>${rPr && `<w:rPr>${rPr}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`

const TEXT =
  `<w:p>${run('Plain text in the box')}</w:p>` +
  `<w:p><w:pPr><w:spacing w:line="300" w:lineRule="exact"/></w:pPr>${run('Fixed ')}${run('bold', '<w:b/>')}</w:p>` +
  `<w:p><w:pPr><w:pStyle w:val="Loud"/></w:pPr>${run('With a style')}</w:p>`

const box = (id: number) =>
  '<w:r><mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">' +
  '<mc:Choice Requires="wps"><w:drawing>' +
  '<wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="251659264" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">' +
  '<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH>' +
  '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>' +
  '<wp:extent cx="1905000" cy="1333500"/><wp:wrapSquare wrapText="bothSides"/>' +
  `<wp:docPr id="${id}" name="Text Box ${id}"/>` +
  '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">' +
  '<wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:cNvSpPr txBox="1"/>' +
  '<wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1905000" cy="1333500"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr>' +
  `<wps:txbx><w:txbxContent>${TEXT}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>` +
  '</a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice></mc:AlternateContent></w:r>'

const STYLES =
  '<w:style w:type="paragraph" w:styleId="Loud"><w:name w:val="Loud"/><w:pPr><w:spacing w:line="480" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr>' +
  '<w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/><w:b/><w:i/><w:caps/><w:color w:val="C00000"/><w:spacing w:val="40"/><w:kern w:val="2"/><w:sz w:val="48"/></w:rPr></w:style>'

const LOUD = '<w:pStyle w:val="Loud"/>'
/** the properties of the paragraph around the box */
const AROUND = {
  'a style with a format of its own': LOUD,
  'a heading': '<w:pStyle w:val="Heading1"/>',
  'its own lines, side and direction':
    '<w:bidi/><w:spacing w:line="600" w:lineRule="exact"/><w:jc w:val="right"/>',
}

for (const [name, pPr] of Object.entries(AROUND))
  for (const grid of ['', '<w:docGrid w:type="lines" w:linePitch="360"/>'])
    test(`the text of a box does not take the format of ${name}${grid && ', on a line grid'}`, async ({
      page,
    }) => {
      // a word before the box keeps the second paragraph a locked block, the box beside the words
      const bodyXml =
        `<w:p><w:pPr>${pPr}</w:pPr>${box(7)}${run('Words beside the box')}</w:p>` +
        `<w:p><w:pPr>${pPr}</w:pPr>${run('Words ')}${box(8)}${run('beside the box')}</w:p>` +
        `<w:p>${run('Last line')}</w:p>`
      const sectPrXml = `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/>${grid}</w:sectPr>`
      const bytes = await buildDocx({ bodyXml, sectPrXml, extraStylesXml: STYLES })
      await fallbackFileApis(page)
      await page.goto('/')
      await dropFile(
        page,
        'box.docx',
        Buffer.from(bytes),
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      )
      const paper = (await editor(page, 'docs')).locator('.editor-scroll .tiptap').first()
      await expect(paper.locator('.doc-textbox')).toHaveCount(2)
      await expect(paper.locator('.doc-box-in-text .doc-textbox')).toHaveCount(1)
      const differences = () =>
        paper.evaluate((root) => {
          const [among, locked] = [...root.querySelectorAll('.doc-textbox')].map((each) => [
            each,
            ...each.querySelectorAll('.doc-textbox-para, .doc-textbox-para *'),
          ])
          if (among!.length !== locked!.length) return ['other elements']
          return among!.flatMap((element, i) => {
            const [a, b] = [getComputedStyle(element), getComputedStyle(locked![i]!)]
            return [...a]
              .filter(
                (property) =>
                  !property.startsWith('--') &&
                  a.getPropertyValue(property) !== b.getPropertyValue(property),
              )
              .map(
                (property) =>
                  `${element.className || element.tagName} ${property}: ${a.getPropertyValue(property)}, locked ${b.getPropertyValue(property)}`,
              )
          })
        })
      await expect.poll(differences).toEqual([])
    })
