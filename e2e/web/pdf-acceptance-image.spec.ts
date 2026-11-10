// SPDX-License-Identifier: Apache-2.0
// PDF-099, PDF-100, PDF-101 (docs/spec/pdf-parity-plan.md, P06): crop, cut out and fade
// a selected page image through the Edit tab, then save, reopen, undo and print.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { closeActive, fallbackFileApis, saveDownload } from './helpers'
import { openPdf } from './pdf-helpers'
import {
  IMAGE_BOX,
  printedPixel,
  renderedOverGreen,
  savedImages,
  stubPrint,
  writeImagePdf,
} from './pdf-acceptance-helpers'

// The ribbon shows every group at this width; narrower, groups fold into menus.
test.use({ viewport: { width: 1920, height: 1080 } })

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await stubPrint(page)
  await page.goto('/')
})

const image = (frame: FrameLocator) => frame.locator('[data-testid^="pdf-editor-image-"]').first()

async function openImageTool(page: Page, frame: FrameLocator, mode: 'crop' | 'cutout' | 'opacity') {
  // Choosing the Edit tab starts editing; clicking it again would collapse the ribbon (PDF-064).
  if ((await frame.getByTestId('tab-edit').getAttribute('aria-selected')) !== 'true')
    await frame.getByTestId('tab-edit').click()
  await image(frame).click()
  await frame.getByTestId(`edit-image-${mode}`).click()
  const dialog = frame.getByRole('dialog')
  await expect(dialog).toBeVisible()
  // the shared dialog (docs/spec/editors.md, Remove Background): By color takes the
  // edge-connected paper without the model, at once in every browser
  if (mode === 'cutout') await dialog.getByRole('radio', { name: 'By color', exact: true }).click()
  // The preview draws once the original pixels have been read.
  await expect(dialog.getByRole('button', { name: 'Apply', exact: true })).toBeEnabled()
  return dialog
}

/** Crop to the ink square, remove the paper, or fade to 50 %, and apply. */
async function applyEdit(page: Page, frame: FrameLocator, mode: 'crop' | 'cutout' | 'opacity') {
  const dialog = await openImageTool(page, frame, mode)
  if (mode === 'crop') {
    // Ten source pixels from each side: exactly the red ink square remains.
    await dialog.getByRole('button', { name: 'Top-left crop handle', exact: true }).focus()
    await page.keyboard.press('Shift+ArrowRight')
    await page.keyboard.press('Shift+ArrowDown')
    await dialog.getByRole('button', { name: 'Bottom-right crop handle', exact: true }).focus()
    await page.keyboard.press('Shift+ArrowLeft')
    await page.keyboard.press('Shift+ArrowUp')
    await page.keyboard.press('Enter')
  } else {
    if (mode === 'opacity') await dialog.getByRole('slider', { name: 'Opacity' }).fill('50')
    await dialog.getByRole('button', { name: 'Apply', exact: true }).click()
  }
  await expect(dialog).toHaveCount(0)
  await expect(frame.getByTestId('status-bar')).toContainText('Modified')
}

/** The Edit tab's Undo: image edits are one step in the text/image editor history. */
async function undoImageEdit(frame: FrameLocator) {
  if ((await frame.getByTestId('tab-edit').getAttribute('aria-selected')) !== 'true')
    await frame.getByTestId('tab-edit').click()
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(frame.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
  await expect(frame.getByRole('button', { name: 'Redo', exact: true })).toBeEnabled()
}

const center = { x: IMAGE_BOX.x + IMAGE_BOX.size / 2, y: IMAGE_BOX.y + IMAGE_BOX.size / 2 }
/** A point in the white paper margin of the fixture image. */
const paper = { x: IMAGE_BOX.x + 10, y: IMAGE_BOX.y + 10 }

// Saving adopts the written bytes and starts a new editor history, so each test
// first proves Undo before saving, then applies the edit again and saves it.

test('PDF image crop by keyboard keeps the region in place, Escape cancels and Undo restores', async ({
  page,
}, info) => {
  const source = await writeImagePdf(info.outputPath('image-source.pdf'))
  expect(await savedImages(source)).toMatchObject([{ width: 40, height: 40 }])
  const frame = await openPdf(page, info.outputPath('image-source.pdf'))

  // Escape discards the adjusted crop without an edit.
  const dialog = await openImageTool(page, frame, 'crop')
  await dialog.getByRole('button', { name: 'Top-left crop handle', exact: true }).focus()
  await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(frame.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
  await expect(frame.getByTestId('status-bar')).not.toContainText('Modified')

  await applyEdit(page, frame, 'crop')
  await undoImageEdit(frame)
  const undone = await saveDownload(page, info, 'image-crop-undone.pdf')
  expect(await savedImages(undone.bytes)).toMatchObject([
    { width: 40, height: 40, left: IMAGE_BOX.x, bottom: IMAGE_BOX.y },
  ])

  await applyEdit(page, frame, 'crop')
  const cropped = await saveDownload(page, info, 'image-cropped.pdf')
  const [kept] = await savedImages(cropped.bytes)
  expect(kept).toMatchObject({ width: 20, height: 20 })
  // The kept quarter stays where it was drawn: 60 points in from each edge.
  expect(kept!.left).toBeCloseTo(IMAGE_BOX.x + 60, 0)
  expect(kept!.bottom).toBeCloseTo(IMAGE_BOX.y + 60, 0)
  expect(kept!.right).toBeCloseTo(IMAGE_BOX.x + 180, 0)
  expect(kept!.top).toBeCloseTo(IMAGE_BOX.y + 180, 0)
  const pixel = await renderedOverGreen(cropped.bytes)
  expect(pixel(center.x, center.y).slice(0, 3)).toEqual([150, 0, 0])
  expect(pixel(paper.x, paper.y).slice(0, 3)).toEqual([0, 255, 0])

  // Reopening the cropped file shows the cropped image as one selectable object.
  await closeActive(page)
  const reopened = await openPdf(page, cropped.path)
  await reopened.getByTestId('tab-edit').click()
  await expect(image(reopened)).toHaveCount(1)
  const pageBox = (await reopened.getByTestId('page-0').boundingBox())!
  const handle = (await image(reopened).boundingBox())!
  expect(handle.width / pageBox.width).toBeCloseTo(120 / 595, 1)
})

test('PDF background cutout removes only the edge-connected paper and survives reopen and undo', async ({
  page,
}, info) => {
  await writeImagePdf(info.outputPath('cutout-source.pdf'))
  const frame = await openPdf(page, info.outputPath('cutout-source.pdf'))
  await applyEdit(page, frame, 'cutout')
  await undoImageEdit(frame)
  const undone = await saveDownload(page, info, 'image-cutout-undone.pdf')
  const restored = await renderedOverGreen(undone.bytes)
  expect(restored(paper.x, paper.y).slice(0, 3)).toEqual([255, 255, 255])

  await applyEdit(page, frame, 'cutout')
  const cut = await saveDownload(page, info, 'image-cutout.pdf')
  expect(await savedImages(cut.bytes)).toMatchObject([{ width: 40, height: 40 }])
  const pixel = await renderedOverGreen(cut.bytes)
  expect(pixel(paper.x, paper.y).slice(0, 3)).toEqual([0, 255, 0])
  expect(pixel(center.x, center.y).slice(0, 3)).toEqual([150, 0, 0])

  await closeActive(page)
  const reopened = await openPdf(page, cut.path)
  await reopened.getByTestId('tab-edit').click()
  await expect(image(reopened)).toHaveCount(1)
})

test('PDF image opacity saves partial alpha, prints faded and undoes to opaque', async ({
  page,
}, info) => {
  await writeImagePdf(info.outputPath('opacity-source.pdf'))
  const frame = await openPdf(page, info.outputPath('opacity-source.pdf'))
  await applyEdit(page, frame, 'opacity')
  await undoImageEdit(frame)
  const undone = await saveDownload(page, info, 'image-opacity-undone.pdf')
  const restored = await renderedOverGreen(undone.bytes)
  expect(restored(center.x, center.y).slice(0, 3)).toEqual([150, 0, 0])

  await applyEdit(page, frame, 'opacity')
  const faded = await saveDownload(page, info, 'image-opacity.pdf')
  const pixel = await renderedOverGreen(faded.bytes)
  const [r, g, b] = pixel(center.x, center.y)
  // Half of the red ink over green: both channels clearly mixed.
  expect(r).toBeGreaterThan(50)
  expect(r).toBeLessThan(110)
  expect(g).toBeGreaterThan(100)
  expect(g).toBeLessThan(160)
  expect(b).toBe(0)

  // Print renders the faded image: the printed ink is lighter than opaque red.
  await page.keyboard.press('ControlOrMeta+p')
  await expect(frame.getByTestId('print-dialog')).toBeVisible()
  await frame.getByTestId('print-submit').click()
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { gladofficePdfPrinted: number }).gladofficePdfPrinted,
      ),
    )
    .toBe(1)
  const ink = await printedPixel(frame, center)
  expect(ink[0]).toBeGreaterThan(190)
  expect(ink[1]).toBeGreaterThan(100)

  await closeActive(page)
  const reopened = await openPdf(page, faded.path)
  await reopened.getByTestId('tab-edit').click()
  await expect(image(reopened)).toHaveCount(1)
})
