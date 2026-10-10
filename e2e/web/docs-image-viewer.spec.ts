// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { buildDocx, IMAGE_PARAGRAPH_XML } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
test('Docs image viewer zooms pans saves original image and leaves the document unchanged', async ({
  page,
}, testInfo) => {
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
    bodyXml: IMAGE_PARAGRAPH_XML + '<w:p><w:r><w:t>Viewer preserves the document</w:t></w:r></w:p>',
    extraRels:
      '<Relationship Id="rId10" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/viewer.png"/>',
    binaryParts: [
      { path: 'word/media/viewer.png', base64, extension: 'png', contentType: 'image/png' },
    ],
  })
  await dropFile(page, 'Image Viewer.docx', Buffer.from(bytes), mime)
  const frame = await editor(page, 'docs')
  const picture = frame.locator('.editor-scroll .doc-img-wrap img').first()
  await expect(picture).toBeVisible()
  const before = await saveDownload(page, testInfo, 'viewer-before.docx')
  await picture.click({ button: 'right' })
  await frame.getByText('View Image', { exact: true }).click()
  const viewer = frame.getByTestId('docs-image-viewer')
  await expect(viewer).toHaveAttribute('role', 'dialog')
  await expect(viewer).toHaveAttribute('aria-label', 'Image viewer')
  const close = viewer.locator('[data-imgview-close]')
  await expect(close).toBeFocused()
  await close.press('Tab')
  await expect(viewer.getByRole('button', { name: 'Zoom Out', exact: true })).toBeFocused()
  await page.keyboard.press('=')
  await expect(viewer.locator('.gs-imgview-zoom')).toHaveText('125%')
  await page.keyboard.press('0')
  const image = viewer.locator('img')
  const bounds = (await image.boundingBox())!
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
  await page.mouse.down()
  await page.mouse.move(bounds.x + bounds.width / 2 + 40, bounds.y + bounds.height / 2 + 20)
  await page.mouse.up()
  await expect(image).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 40, 20)')
  await page.keyboard.press('0')
  await expect(image).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)')
  const next = page.waitForEvent('download')
  await viewer.getByRole('button', { name: 'Save Image As…', exact: true }).click()
  const download = await next
  const path = testInfo.outputPath('viewer-image.png')
  await download.saveAs(path)
  expect(await download.failure()).toBeNull()
  expect((await readFile(path)).equals(Buffer.from(base64, 'base64'))).toBe(true)
  await close.focus()
  await close.press('Escape')
  await expect(viewer).toHaveCount(0)
  const after = await saveDownload(page, testInfo, 'viewer-after.docx')
  expect(after.bytes.equals(before.bytes)).toBe(true)
})
