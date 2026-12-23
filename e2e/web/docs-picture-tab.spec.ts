// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Locator, type Page } from '@playwright/test'
import { parseDocx } from '@gladoffice/docx-engine'
import { buildDocx, IMAGE_PARAGRAPH_XML } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

test.slow()

// The parser smoke-test fixture omits the geometry needed for rotation and flips.
const PICTURE_PARAGRAPH_XML = IMAGE_PARAGRAPH_XML.replace(
  '<a:graphic ',
  '<wp:docPr id="1" name="Picture Format target"/><a:graphic ',
)
  .replace(
    '<pic:pic>',
    '<pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="Picture Format target"/><pic:cNvPicPr/></pic:nvPicPr>',
  )
  .replace('</pic:blipFill>', '<a:stretch><a:fillRect/></a:stretch></pic:blipFill>')
  .replace(
    '</pic:pic>',
    '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>',
  )
const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
async function openPicture(page: Page) {
  await fallbackFileApis(page)
  await page.goto('/')
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 120
    canvas.height = 80
    canvas.getContext('2d')!.fillRect(0, 0, 120, 80)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  const bytes = await buildDocx({
    bodyXml: PICTURE_PARAGRAPH_XML + '<w:p><w:r><w:t>Picture Format target</w:t></w:r></w:p>',
    extraRels:
      '<Relationship Id="rId10" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/picture.png"/>',
    binaryParts: [
      { path: 'word/media/picture.png', base64, extension: 'png', contentType: 'image/png' },
    ],
  })
  await dropFile(page, 'Picture Format.docx', Buffer.from(bytes), mime)
  const frame = await editor(page, 'docs')
  const picture = frame.locator('.editor-scroll .tiptap .doc-img-wrap img').first()
  await expect(picture).toBeVisible()
  await picture.click()
  const tab = frame.getByTestId('docs-picture-format')
  await expect(tab).toBeVisible()
  return { frame, tab, picture }
}
async function length(tab: Locator, label: string, value: string) {
  const field = tab.getByRole('textbox', { name: label, exact: true })
  await field.fill(value)
  await field.press('Enter')
}

test('Docs Picture Format saves rotation flip alignment wrap and exact sizes', async ({
  page,
}, testInfo) => {
  const { frame, tab } = await openPicture(page)
  await tab.getByRole('button', { name: 'Rotate Right 90°', exact: true }).click()
  await expect(frame.locator('.editor-scroll .tiptap').first()).toBeFocused()
  await tab.getByRole('button', { name: 'Flip Horizontal', exact: true }).click()
  await tab.getByRole('button', { name: 'Flip Vertical', exact: true }).click()
  await tab.getByRole('button', { name: /^Center \(/ }).click()
  await tab.getByRole('checkbox', { name: 'Lock aspect ratio', exact: true }).uncheck()
  await length(tab, 'Width', '2 in')
  await length(tab, 'Height', '1 in')
  const inline = await saveDownload(page, testInfo, 'picture-format-inline.docx')
  const inlineImage = (await parseDocx(inline.bytes)).blocks.find(
    (block) => block.type === 'image',
  )!
  expect(inlineImage).toMatchObject({
    imageRotDeg: 90,
    imageFlipH: true,
    imageFlipV: true,
    imageAlign: 'center',
    imageWidthPx: 192,
    imageHeightPx: 96,
  })
  const wrap = tab.getByRole('combobox', { name: 'Wrap Text', exact: true })
  await wrap.click()
  await tab.locator('[role="option"][data-value="square-right"]').click()
  const saved = await saveDownload(page, testInfo, 'picture-format-wrap.docx')
  expect(
    (await parseDocx(saved.bytes)).blocks.find((block) => block.type === 'image'),
  ).toMatchObject({
    imageWrap: 'square-right',
    imageRotDeg: 90,
    imageFlipH: true,
    imageFlipV: true,
    imageWidthPx: 192,
    imageHeightPx: 96,
  })
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(wrap).toHaveAttribute('data-value', '')
  await frame.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(wrap).toHaveAttribute('data-value', 'square-right')
  await dropFile(page, 'Picture Format reopened.docx', saved.bytes, mime)
  const reopened = await editor(page, 'docs')
  await reopened.locator('.editor-scroll .tiptap .doc-img-wrap img').first().click()
  const reopenedTab = reopened.getByTestId('docs-picture-format')
  await expect(
    reopenedTab.getByRole('button', { name: 'Flip Horizontal', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(
    reopenedTab.getByRole('combobox', { name: 'Wrap Text', exact: true }),
  ).toHaveAttribute('data-value', 'square-right')
})

test('Docs Picture Format resets intrinsic size and preserves picture dialog launchers', async ({
  page,
}, testInfo) => {
  const { frame, tab } = await openPicture(page)
  await length(tab, 'Width', '3 in')
  await tab.getByRole('button', { name: 'Reset Size', exact: true }).click()
  await expect(tab.getByRole('textbox', { name: 'Width', exact: true })).toHaveValue(/^1\.25/)
  const saved = await saveDownload(page, testInfo, 'picture-reset.docx')
  expect(
    (await parseDocx(saved.bytes)).blocks.find((block) => block.type === 'image'),
  ).toMatchObject({ imageWidthPx: 120, imageHeightPx: 80 })
  // the shared Remove background dialog names itself (docs/spec/editors.md, Remove Background)
  for (const [label, title] of [
    ['Crop', 'Crop'],
    ['Remove Background', 'Remove background'],
  ]) {
    await tab.getByRole('button', { name: label, exact: true }).click()
    const dialog = frame.getByRole('dialog', { name: title, exact: true })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(dialog).toHaveCount(0)
  }
  const chooser = page.waitForEvent('filechooser')
  await tab.getByRole('button', { name: 'Replace Image', exact: true }).click()
  await (await chooser).setFiles([])
  const cancelled = await saveDownload(page, testInfo, 'picture-replace-cancelled.docx')
  expect(cancelled.bytes.equals(saved.bytes)).toBe(true)
})
