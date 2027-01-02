// SPDX-License-Identifier: Apache-2.0
// Adapted from the imported PDF editor browser suite (cb677b18).
import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { unzipSync, strFromU8 } from 'fflate'
import { extractPageText } from '../../apps/pdf/src/engine/pdfium/text'
import { readAnnotations } from '../../apps/pdf/src/engine/pdfium/annots'
import { renderPage } from '../../apps/pdf/src/engine/pdfium/render'
import { editor, fallbackFileApis, saveDownload } from './helpers'
import { inspectPdf, openPdf, samplePdf } from './pdf-helpers'

// The ribbon shows every group at this width; narrower, groups fold into menus.
test.use({ viewport: { width: 1920, height: 1080 } })

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('pdf Bates numbering and comparison expose saved and original differences', async ({
  page,
}, info) => {
  const frame = await openPdf(page)
  await frame.getByTestId('tab-pages').click()
  await frame.getByTestId('layout-bates').click()
  await frame.getByLabel('Prefix', { exact: true }).fill('CASE-')
  await frame.getByTestId('bates-submit').click()
  await expect(frame.getByTestId('bates-dialog')).toHaveCount(0)
  await frame.getByTestId('tab-review').click()
  await frame.getByTestId('review-compare').click()
  const chooser = page.waitForEvent('filechooser')
  await frame.getByRole('button', { name: 'Choose the second PDF…' }).click()
  await (await chooser).setFiles(samplePdf)
  await frame.getByTestId('compare-run').click()
  await expect(frame.getByTestId('compare-dialog')).toContainText('2 of 2 pages differ')
  await frame.getByRole('combobox', { name: 'View', exact: true }).click()
  await frame.locator('[role="option"][data-value="text"]').click()
  await expect(frame.getByTestId('compare-dialog').locator('pre').first()).toContainText(
    'CASE-000001',
  )
  await frame
    .getByTestId('compare-dialog')
    .getByRole('button', { name: 'Close', exact: true })
    .last()
    .click()
  const saved = await saveDownload(page, info, 'bates.pdf')
  await inspectPdf(saved.bytes, (doc) => expect(extractPageText(doc, 1)).toContain('CASE-000002'))
})

test('pdf calibrated measurements save annotations and labels', async ({ page }, info) => {
  const frame = await openPdf(page)
  await frame.getByTestId('tab-review').click()
  await frame.getByTestId('review-measure').click()
  const svg = frame.getByTestId('measure-canvas')
  await expect(svg).toBeVisible()
  await svg.click({ position: { x: 100, y: 100 } })
  await svg.click({ position: { x: 200, y: 100 } })
  await expect(frame.getByTestId('measure-result')).toContainText('mm')
  await frame.getByTestId('measure-save').click()
  await expect(frame.getByTestId('measure-dialog')).toHaveCount(0)
  const saved = await saveDownload(page, info, 'measurement.pdf')
  await inspectPdf(saved.bytes, (doc) => {
    const annotations = readAnnotations(doc, 0)
    expect(annotations.some((a) => a.subject === 'Measurement: distance')).toBe(true)
    expect(annotations.filter((a) => a.hasAppearance)).toHaveLength(2)
  })
})

test('pdf batch exports sequential Bates files and a report', async ({ page }) => {
  const frame = await openPdf(page)
  await frame.getByTestId('tab-pages').click()
  await frame.getByTestId('convert-batch').click()
  const chooser = page.waitForEvent('filechooser')
  await frame.getByTestId('batch-choose').click()
  const bytes = readFileSync(samplePdf)
  await (
    await chooser
  ).setFiles([
    { name: 'first.pdf', mimeType: 'application/pdf', buffer: bytes },
    { name: 'second.pdf', mimeType: 'application/pdf', buffer: bytes },
  ])
  await frame.getByTestId('batch-rotate').uncheck()
  await frame.getByTestId('batch-bates').check()
  await frame.getByTestId('batch-run').click()
  await expect(frame.getByTestId('batch-dialog')).toContainText('2 of 2 files completed')
  const download = page.waitForEvent('download')
  await frame.getByTestId('batch-download').click()
  const files = unzipSync(readFileSync(await (await download).path()))
  expect(JSON.parse(strFromU8(files['manifest.json']!)).files[1].firstBates).toBe(3)
  await inspectPdf(files['second-processed.pdf']!, (doc) =>
    expect(extractPageText(doc, 1)).toContain('000004'),
  )
})

test('pdf HTML conversion paginates without executing scripts or requesting external resources', async ({
  page,
}, info) => {
  const external: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('html-test.invalid')) external.push(r.url())
  })
  const frame = await openPdf(page)
  // HTML comes in through Home › Combine files, as a new PDF of its own
  await frame.getByTestId('home-combine').click()
  const dialog = frame.getByTestId('add-files-dialog')
  await dialog.getByTestId('add-files-remove').click()
  const chooser = page.waitForEvent('filechooser')
  await dialog.getByTestId('add-files-choose').click()
  await (
    await chooser
  ).setFiles({
    name: 'page.html',
    mimeType: 'text/html',
    buffer: Buffer.from(
      '<style>h1{color:rgb(200,0,0)} .next{break-before:page}</style><h1>FIRST PAGE</h1><p>Offline document</p><div class="next"><h1>SECOND PAGE</h1></div><script>parent.htmlExecutedForTest=true</script><img src="https://html-test.invalid/a.png"><p style="background-image:url(https://html-test.invalid/b.png)">END</p>',
    ),
  })
  await dialog.getByTestId('add-files-submit').click()
  await expect(page.locator('.tab')).toHaveCount(2)
  await expect(frame.getByTestId('add-files-dialog')).toHaveCount(0)
  expect(
    await frame
      .locator('body')
      .evaluate(() => (window as unknown as Record<string, unknown>).htmlExecutedForTest),
  ).toBeUndefined()
  expect(external).toEqual([])
  // Conversion opens a new tab; the original tab remains unchanged.
  await expect(page.getByRole('tab', { name: /sample\.pdf/ })).not.toHaveClass(/dirty/)
  const converted = await editor(page, 'pdf')
  await expect(converted.getByTestId('page-count')).toHaveText(/2/)
  const saved = await saveDownload(page, info, 'converted-html.pdf')
  await inspectPdf(saved.bytes, (doc) => {
    expect(doc.pageCount).toBe(2)
    for (let i = 0; i < 2; i++) {
      const bitmap = renderPage(doc, i, { scale: 1 })
      let red = 0
      let darkAbove = 0
      for (let j = 0; j < bitmap.data.length; j += 4)
        if (bitmap.data[j]! > 100 && bitmap.data[j + 1]! < 80) red++
        else if (!red && bitmap.data[j]! < 160) darkAbove++
      expect(red).toBeGreaterThan(160)
      // a page begins with its heading, not with the rest of a line the page before cut
      expect(darkAbove).toBe(0)
    }
  })
})
