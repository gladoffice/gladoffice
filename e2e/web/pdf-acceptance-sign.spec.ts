// SPDX-License-Identifier: Apache-2.0
// PDF-105 and PDF-106 (docs/spec/pdf-parity-plan.md, P07): Black & white clean-up of an
// image signature, and signing an empty signature field by clicking it. Both are
// visual stamps; neither sets a cryptographic /V.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { createBlankDocument } from '../../apps/pdf/src/engine/pdfium/create'
import { ANNOT, readAnnotations } from '../../apps/pdf/src/engine/pdfium/annots'
import { allFields } from '../../apps/pdf/src/engine/pdfium/forms'
import { addSignatureField } from '../../apps/pdf/src/engine/sign'
import { closeActive, fallbackFileApis, saveDownload } from './helpers'
import { inspectPdf, openPdf } from './pdf-helpers'
import { inkOnPaper, pngBytes, renderedOverGreen } from './pdf-acceptance-helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

const stamps = (bytes: Uint8Array) =>
  inspectPdf(bytes, (doc) =>
    readAnnotations(doc, 0).filter((annotation) => annotation.subtype === ANNOT.STAMP),
  )

/** Document-level Undo from the page, as a keyboard user does after saving. */
async function undoFromPage(page: Page, frame: FrameLocator) {
  await frame.getByTestId('page-stage').focus()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(frame.getByTestId('busy')).toHaveCount(0)
}

test('PDF Black & white turns an image signature into transparent black ink that saves, undoes and reopens', async ({
  page,
}, info) => {
  const frame = await openPdf(page)
  await frame.getByTestId('home-quicksign').click()
  await frame.getByTestId('quicksign-tab-image').click()
  const chooser = page.waitForEvent('filechooser')
  await frame.getByTestId('quicksign-dialog').getByRole('button', { name: 'Browse…' }).click()
  await (
    await chooser
  ).setFiles({
    name: 'signature.png',
    mimeType: 'image/png',
    buffer: Buffer.from(await pngBytes(inkOnPaper(40, 10))),
  })
  const cleanup = frame.getByRole('checkbox', { name: 'Black & white', exact: true })
  await expect(cleanup).not.toBeChecked()
  await cleanup.check()
  await frame.getByTestId('quicksign-place').click()
  await expect(frame.getByTestId('quicksign-dialog')).toHaveCount(0)
  const box = (await frame.getByTestId('page-0').boundingBox())!
  // Above the red block, inside the visible part of the fit-width page.
  await page.mouse.click(box.x + box.width * 0.7, box.y + 100)
  await expect(frame.locator('[data-testid^="annot-0-"][data-subtype="13"]')).toHaveCount(1)
  await page.keyboard.press('Escape')

  const signed = await saveDownload(page, info, 'image-signature.pdf')
  const [stamp] = await stamps(signed.bytes)
  expect(stamp).toBeDefined()
  const pixel = await renderedOverGreen(signed.bytes)
  const { left, right, bottom, top } = stamp!.rect
  const middle = { x: (left + right) / 2, y: (bottom + top) / 2 }
  // The white paper became transparent and the red ink became black.
  expect(pixel(left + (right - left) * 0.1, middle.y).slice(0, 3)).toEqual([0, 255, 0])
  expect(pixel(middle.x, middle.y).slice(0, 3)).toEqual([0, 0, 0])

  // The cleaned image is offered again as a saved signature.
  await frame.getByTestId('home-quicksign').click()
  await expect(
    frame.getByTestId('quicksign-dialog').getByRole('button', { name: 'Use this signature' }),
  ).toHaveCount(1)
  await frame.getByTestId('quicksign-dialog').getByRole('button', { name: 'Cancel' }).click()

  await undoFromPage(page, frame)
  await expect(frame.locator('[data-testid^="annot-0-"][data-subtype="13"]')).toHaveCount(0)
  const undone = await saveDownload(page, info, 'image-signature-undone.pdf')
  expect(await stamps(undone.bytes)).toEqual([])

  await closeActive(page)
  const reopened = await openPdf(page, signed.path)
  await expect(reopened.locator('[data-testid^="annot-0-"][data-subtype="13"]')).toHaveCount(1)
})

test('PDF clicking an empty signature field fits a typed signature inside it without signing it', async ({
  page,
}, info) => {
  const field = { left: 100, bottom: 500, right: 340, top: 580 }
  const path = info.outputPath('signature-field.pdf')
  await writeFile(path, await addSignatureField(await createBlankDocument(1), 0, field, 'Approval'))
  const frame = await openPdf(page, path)
  const widget = frame.getByTestId('fill-0-0')
  await expect(widget).toHaveAccessibleName('Add visual signature: Approval')
  await widget.click()
  const dialog = frame.getByTestId('quicksign-dialog')
  await expect(dialog).toBeVisible()
  await frame.getByTestId('quicksign-tab-type').click()
  await frame.getByTestId('quicksign-typed').fill('Ada Lovelace')
  await frame.getByTestId('quicksign-place').click()
  await expect(dialog).toHaveCount(0)
  // Placed straight into the field: no extra click on the page.
  await expect(frame.locator('[data-testid^="annot-0-"][data-subtype="13"]')).toHaveCount(1)
  await expect(widget).toHaveAccessibleName('Approval')

  const signed = await saveDownload(page, info, 'field-signed.pdf')
  const [stamp] = await stamps(signed.bytes)
  const inset = Math.min(field.right - field.left, field.top - field.bottom) * 0.08
  expect(stamp!.rect.left).toBeGreaterThanOrEqual(field.left + inset - 0.5)
  expect(stamp!.rect.right).toBeLessThanOrEqual(field.right - inset + 0.5)
  expect(stamp!.rect.bottom).toBeGreaterThanOrEqual(field.bottom + inset - 0.5)
  expect(stamp!.rect.top).toBeLessThanOrEqual(field.top - inset + 0.5)
  // Fitted: one dimension fills the inset box.
  expect(
    Math.max(
      (stamp!.rect.right - stamp!.rect.left) / (field.right - field.left - 2 * inset),
      (stamp!.rect.top - stamp!.rect.bottom) / (field.top - field.bottom - 2 * inset),
    ),
  ).toBeCloseTo(1, 2)
  // A visual mark never becomes a digital signature value.
  expect(await inspectPdf(signed.bytes, (doc) => allFields(doc).map(({ field }) => field))).toEqual(
    [expect.objectContaining({ name: 'Approval', value: '' })],
  )

  await undoFromPage(page, frame)
  await expect(frame.locator('[data-testid^="annot-0-"][data-subtype="13"]')).toHaveCount(0)
  await expect(widget).toHaveAccessibleName('Add visual signature: Approval')
  const undone = await saveDownload(page, info, 'field-unsigned.pdf')
  expect(await stamps(undone.bytes)).toEqual([])

  // After reopening, the field still knows it carries a visual signature.
  await closeActive(page)
  const reopened = await openPdf(page, signed.path)
  await expect(reopened.getByTestId('fill-0-0')).toHaveAccessibleName('Approval')
  await expect(reopened.locator('[data-testid^="annot-0-"][data-subtype="13"]')).toHaveCount(1)
})
