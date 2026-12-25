// SPDX-License-Identifier: Apache-2.0
// Adapted from the imported PDF editor browser suite (cb677b18).
import { readFileSync, writeFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { unzipSync } from 'fflate'
import { encodeRgbaAsPng } from '../../apps/pdf/src/engine/convert'
import { extractPageText } from '../../apps/pdf/src/engine/pdfium/text'
import { rasterizePage } from '../../apps/pdf/src/engine/pdfium/redact'
import { createBlankDocument } from '../../apps/pdf/src/engine/pdfium/create'
import {
  createTextObject,
  generateContent,
  insertObject,
} from '../../apps/pdf/src/engine/pdfium/objects'
import { editor, fallbackFileApis, saveDownload } from './helpers'
import { inspectPdf, openPdf } from './pdf-helpers'

function solidPng(w: number, h: number, rgb: [number, number, number]): Promise<Uint8Array> {
  const rgba = new Uint8Array(w * h * 4)
  for (let i = 0; i < w * h; i++) rgba.set([...rgb, 255], i * 4)
  return encodeRgbaAsPng({ rgba, width: w, height: h })
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.addInitScript(() => {
    const top = window.top as unknown as { gladofficePdfPrinted: number }
    if (window === window.top) top.gladofficePdfPrinted = 0
    window.print = () => {
      top.gladofficePdfPrinted++
    }
  })
  await page.goto('/')
})

test('pdf images convert to a new file, export and print', async ({ page }) => {
  const original = await openPdf(page)
  // Home › Combine files starts from the open document; this PDF is the pictures only
  await original.getByTestId('home-combine').click()
  const dialog = original.getByTestId('add-files-dialog')
  await expect(dialog.getByTestId('add-files-row')).toHaveCount(1)
  await dialog.getByTestId('add-files-remove').click()
  const chooser = page.waitForEvent('filechooser')
  await dialog.getByTestId('add-files-choose').click()
  await (
    await chooser
  ).setFiles([
    {
      name: 'red.png',
      mimeType: 'image/png',
      buffer: Buffer.from(await solidPng(200, 100, [255, 0, 0])),
    },
    {
      name: 'blue.png',
      mimeType: 'image/png',
      buffer: Buffer.from(await solidPng(100, 300, [0, 0, 255])),
    },
  ])
  await expect(dialog.getByTestId('add-files-row')).toHaveCount(2)
  await dialog.getByTestId('add-files-submit').click()
  // The new PDF opens in its own tab; the original tab stays as it was.
  await expect(page.locator('.tab')).toHaveCount(2)
  await expect(page.getByRole('tab', { name: /sample\.pdf/ })).not.toHaveClass(/dirty/)
  const frame = await editor(page, 'pdf')
  await expect(frame.getByTestId('page-count')).toContainText('2')
  await frame.getByTestId('tab-convert').click()
  const zipDownload = page.waitForEvent('download')
  await frame.getByTestId('convert-to-images').click()
  await frame.getByTestId('to-images-submit').click()
  const zip = unzipSync(readFileSync(await (await zipDownload).path()))
  expect(Object.keys(zip).sort()).toEqual(['Combined-1.png', 'Combined-2.png'])
  expect(Array.from(zip['Combined-1.png']!.subarray(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47])

  // Return to the original document to extract text and print both pages.
  await page.getByRole('tab', { name: /sample\.pdf/ }).click()
  await original.getByTestId('tab-convert').click()
  await original.getByTestId('convert-extract-text').click()
  await original.getByTestId('extract-text-submit').click()
  await expect(original.getByTestId('extract-text-output')).toHaveValue(
    /Sample page 1[\s\S]*Sample page 2/,
  )
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+p')
  await expect(original.getByTestId('print-dialog')).toBeVisible()
  await original.getByTestId('print-submit').click()
  await expect(original.getByTestId('print-frame')).toBeAttached()
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { gladofficePdfPrinted: number }).gladofficePdfPrinted,
      ),
    )
    .toBe(1)
  await expect(
    original.frameLocator('[data-testid="print-frame"]').locator('img.page'),
  ).toHaveCount(2)
})

test('pdf OCR adds a searchable text layer using self-hosted assets', async ({ page }, info) => {
  test.setTimeout(90_000)
  const scanned = info.outputPath('scanned.pdf')
  const blank = await createBlankDocument(2, { width: 360, height: 160 })
  await inspectPdf(blank, async (doc) => {
    // Full sentences let orientation detection recognize a confident upright scan.
    // Keep two pages to exercise the complete OCR job and saved text on both pages.
    for (let i = 0; i < 2; i++) {
      const text = createTextObject(
        doc,
        `Sample page ${i + 1} contains searchable words.`,
        { font: 'Helvetica', size: 14, color: { r: 0, g: 0, b: 0, a: 255 } },
        { x: 20, y: 100, anchor: 'left' },
      )
      insertObject(doc, i, text)
      generateContent(doc, i)
      await rasterizePage(doc, i, 150)
      expect(extractPageText(doc, i).trim()).toBe('')
    }
    writeFileSync(scanned, doc.save())
  })
  const external: string[] = []
  const origin = new URL(page.url()).origin
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== origin) external.push(r.url())
  })
  const frame = await openPdf(page, scanned)
  await frame.getByTestId('tab-convert').click()
  await frame.getByTestId('convert-ocr').click()
  await frame.getByTestId('ocr-submit').click()
  await expect(frame.getByTestId('busy')).toBeVisible()
  await expect(frame.getByTestId('busy')).toBeHidden({ timeout: 60_000 })
  await expect(frame.getByText('OCR finished: 2 page(s) processed')).toBeVisible()
  await expect(page.locator('.tab[aria-selected="true"]')).toHaveClass(/dirty/)
  await frame.getByTestId('tab-home').click()
  await frame.getByTestId('home-find').click()
  await frame.getByTestId('find-input').fill('Sample')
  await expect(frame.getByTestId('find-count')).toContainText(/\d+ of \d+/)
  const saved = await saveDownload(page, info, 'searchable.pdf')
  await inspectPdf(saved.bytes, (doc) => {
    expect(extractPageText(doc, 0)).toContain('Sample')
    expect(extractPageText(doc, 1)).toContain('searchable words')
  })
  expect(external).toEqual([])
})
