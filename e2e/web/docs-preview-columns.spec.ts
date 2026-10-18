// SPDX-License-Identifier: Apache-2.0
import { expect, test, type FrameLocator } from '@playwright/test'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis } from './helpers'

const WPS = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape'

/** a filled textbox anchored to the page (posOffset EMU), wrapNone, behind or in front of the text */
function pageBox(opts: {
  id: number
  x: number
  y: number
  cx: number
  cy: number
  fill: string
  behind: boolean
  text?: string
}): string {
  return (
    '<w:p><w:r><w:drawing>' +
    `<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${opts.id}" behindDoc="${opts.behind ? 1 : 0}" locked="0" layoutInCell="1" allowOverlap="1">` +
    '<wp:simplePos x="0" y="0"/>' +
    `<wp:positionH relativeFrom="page"><wp:posOffset>${opts.x}</wp:posOffset></wp:positionH>` +
    `<wp:positionV relativeFrom="page"><wp:posOffset>${opts.y}</wp:posOffset></wp:positionV>` +
    `<wp:extent cx="${opts.cx}" cy="${opts.cy}"/>` +
    `${opts.behind ? '<wp:wrapNone/>' : '<wp:wrapTopAndBottom/>'}<wp:docPr id="${opts.id}" name="Box ${opts.id}"/>` +
    '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
    `<a:graphicData uri="${WPS}"><wps:wsp xmlns:wps="${WPS}"><wps:cNvSpPr txBox="1"/>` +
    `<wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${opts.cx}" cy="${opts.cy}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="${opts.fill}"/></a:solidFill></wps:spPr>` +
    `<wps:txbx><w:txbxContent><w:p><w:r><w:t>${opts.text ?? ''}</w:t></w:r></w:p></w:txbxContent></wps:txbx>` +
    '<wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>'
  )
}

const text = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`
const section = (cols: number) =>
  '<w:p><w:pPr><w:sectPr><w:type w:val="continuous"/><w:pgSz w:w="11906" w:h="16838"/>' +
  '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/>' +
  `<w:cols w:num="${cols}" w:space="720"/></w:sectPr></w:pPr></w:p>`

async function openPreview(page: import('@playwright/test').Page, bodyXml: string) {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({ bodyXml, sectPrExtra: '<w:type w:val="continuous"/>' })
  await dropFile(
    page,
    'Columns.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  await expect(frame.locator('.editor-scroll .tiptap.doc-page')).toContainText('Right column line')
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'View', exact: true }).click()
  await frame
    .locator('.ribbon-body')
    .getByRole('button', { name: 'Page Preview', exact: true })
    .click()
  const preview = frame.locator('.pagination-preview')
  await expect(preview.locator('.pv-page')).toHaveCount(1)
  await expect(preview.locator('.pv-region')).toHaveCount(3)
  return { frame, preview }
}

/** whether a preview element's text shows: hiding it must change the pixels */
async function shows(
  page: import('@playwright/test').Page,
  frame: FrameLocator,
  selector: string,
): Promise<boolean> {
  const target = frame.locator('.pagination-preview .pv-col').locator(selector).first()
  await target.scrollIntoViewIfNeeded()
  // the page's own pixels at the element's box (no stability wait on the clone)
  const box = (await target.boundingBox())!
  const shot = () => page.screenshot({ clip: box, animations: 'disabled' })
  const before = await shot()
  await target.evaluate((el) => ((el as HTMLElement).style.visibility = 'hidden'))
  const after = await shot()
  await target.evaluate((el) => (el as HTMLElement).style.removeProperty('visibility'))
  return !before.equals(after)
}

test('a page of column regions shows its text over the page art behind it', async ({ page }) => {
  // a full-page coloured panel behind the text (page art every column window
  // carries), then one column, two columns and one column again on one page
  const { frame } = await openPreview(
    page,
    pageBox({ id: 9, x: 0, y: 0, cx: 7560310, cy: 10692130, fill: 'E8DCC0', behind: true }) +
      text('Opening line') +
      section(1) +
      text('Left column line') +
      text('Right column line') +
      '<w:p><w:r><w:br w:type="column"/></w:r></w:p>' +
      section(2) +
      text('Closing line'),
  )
  // each window holds a clone of the whole document: a later window's page art
  // painted over the earlier windows' text
  expect(await shows(page, frame, 'p:has-text("Opening line")')).toBe(true)
  expect(await shows(page, frame, 'p:has-text("Left column line")')).toBe(true)
  expect(await shows(page, frame, 'p:has-text("Closing line")')).toBe(true)
})

test('a single-column region on a column page clips at the paper edge', async ({ page }) => {
  // a page-wide card (top and bottom, page-relative) above a two-column region
  const { preview } = await openPreview(
    page,
    pageBox({
      id: 7,
      x: 0,
      y: 1905000,
      cx: 7560310,
      cy: 952500,
      fill: '2E6E5C',
      behind: false,
      text: 'Card across the page',
    }) +
      text('Opening line') +
      section(1) +
      text('Left column line') +
      text('Right column line') +
      section(2) +
      text('Closing line'),
  )
  const sheet = (await preview.locator('.pv-page').boundingBox())!
  const clip = (await preview.locator('.pv-region').first().locator('.pv-clip').boundingBox())!
  // the window spans the paper, so the card's margin overhang is not cut
  expect(Math.round(clip.x)).toBe(Math.round(sheet.x))
  expect(Math.round(clip.width)).toBe(Math.round(sheet.width))
  // a two-column region keeps its per-column windows
  const cols = preview.locator('.pv-region').nth(1).locator('.pv-col')
  await expect(cols).toHaveCount(2)
  expect((await cols.first().boundingBox())!.width).toBeLessThan(sheet.width / 2)
})
