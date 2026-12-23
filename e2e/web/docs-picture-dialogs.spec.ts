// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Locator, type Page } from '@playwright/test'
import JSZip from 'jszip'
import { buildDocx, IMAGE_PARAGRAPH_XML } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

test.slow()

const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
async function openPicture(page: Page) {
  await fallbackFileApis(page)
  await page.goto('/')
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 120
    canvas.height = 80
    const context = canvas.getContext('2d')!
    context.fillStyle = 'white'
    context.fillRect(0, 0, 120, 80)
    context.fillStyle = 'red'
    context.fillRect(30, 20, 60, 40)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  const bytes = await buildDocx({
    bodyXml:
      IMAGE_PARAGRAPH_XML.replace(
        '</pic:blipFill>',
        '<a:srcRect l="10000" t="10000" r="10000" b="10000"/></pic:blipFill>',
      ) + '<w:p><w:r><w:t>Picture target</w:t></w:r></w:p>',
    extraRels:
      '<Relationship Id="rId10" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/>',
    binaryParts: [
      { path: 'word/media/image1.png', base64, extension: 'png', contentType: 'image/png' },
    ],
  })
  await dropFile(page, 'Picture dialogs.docx', Buffer.from(bytes), mime)
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  const picture = content.locator('.doc-img-wrap img').first()
  await expect(picture).toBeVisible()
  await picture.click()
  return { frame, picture, content, original: Buffer.from(bytes) }
}
async function size(picture: Locator) {
  return picture.evaluate((image: HTMLImageElement) => [image.naturalWidth, image.naturalHeight])
}
async function alpha(picture: Locator) {
  return picture.evaluate((image: HTMLImageElement) => {
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    return [context.getImageData(0, 0, 1, 1).data[3], context.getImageData(60, 40, 1, 1).data[3]]
  })
}
async function cropCorner(page: Page, dialog: Locator) {
  const handle = dialog.locator('[data-crop-handle="nw"]')
  const box = await handle.boundingBox()
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
  await page.mouse.down()
  await page.mouse.move(box!.x + box!.width / 2 + 30, box!.y + box!.height / 2 + 20, { steps: 4 })
  await page.mouse.up()
}

test('Docs crops a picture, undoes, redoes and reopens saved bytes', async ({ page }, testInfo) => {
  const { frame, picture } = await openPicture(page)
  await frame.getByRole('button', { name: 'Crop', exact: true }).click()
  const dialog = frame.getByRole('dialog', { name: 'Crop', exact: true })
  await expect(dialog.locator('[data-crop-handle]')).toHaveCount(9)
  await cropCorner(page, dialog)
  await page.keyboard.press('Enter')
  await expect(dialog).toHaveCount(0)
  await expect.poll(() => size(picture)).toEqual([90, 60])
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(() => size(picture)).toEqual([120, 80])
  await frame.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect.poll(() => size(picture)).toEqual([90, 60])
  const saved = await saveDownload(page, testInfo, 'cropped-picture.docx')
  const zip = await JSZip.loadAsync(saved.bytes)
  const xml = await zip.file('word/document.xml')!.async('string')
  expect(xml).not.toContain('<a:srcRect')
  await dropFile(page, 'Cropped reopened.docx', saved.bytes, mime)
  const reopened = await editor(page, 'docs')
  await expect
    .poll(() => size(reopened.locator('.editor-scroll .tiptap .doc-img-wrap img').first()))
    .toEqual([90, 60])
})

test('Docs removes a picture background and reopens transparent pixels', async ({
  page,
}, testInfo) => {
  const { frame, picture } = await openPicture(page)
  await frame.getByRole('button', { name: 'Remove Background', exact: true }).click()
  // the shared dialog (docs/spec/editors.md, Remove Background): By color, without the model
  const dialog = frame.getByRole('dialog', { name: 'Remove background', exact: true })
  await dialog.getByRole('radio', { name: 'By color', exact: true }).click()
  await expect(dialog.getByRole('slider')).toHaveValue('15')
  await dialog.getByRole('slider').fill('35')
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect.poll(() => alpha(picture)).toEqual([0, 255])
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(() => alpha(picture)).toEqual([255, 255])
  await frame.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect.poll(() => alpha(picture)).toEqual([0, 255])
  const saved = await saveDownload(page, testInfo, 'cutout-picture.docx')
  await dropFile(page, 'Cutout reopened.docx', saved.bytes, mime)
  const reopened = await editor(page, 'docs')
  await expect
    .poll(() => alpha(reopened.locator('.editor-scroll .tiptap .doc-img-wrap img').first()))
    .toEqual([0, 255])
})

test('Docs picture dialogs cancel without editing and fit a narrow viewport', async ({
  page,
}, testInfo) => {
  const { frame, picture, original } = await openPicture(page)
  const crop = frame.getByRole('button', { name: 'Crop', exact: true })
  await crop.click()
  const dialog = frame.getByRole('dialog', { name: 'Crop', exact: true })
  await cropCorner(page, dialog)
  await page.setViewportSize({ width: 390, height: 600 })
  const bounds = await dialog.boundingBox()
  expect(bounds!.x).toBeGreaterThanOrEqual(0)
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390)
  await dialog.getByRole('button', { name: 'Apply', exact: true }).focus()
  await page.keyboard.press('Tab')
  // Tab at the last control wraps to the first: the title bar's close button
  await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect.poll(() => size(picture)).toEqual([120, 80])
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
  const saved = await saveDownload(page, testInfo, 'cancelled-picture.docx')
  expect(saved.bytes.equals(original)).toBe(true)
})
