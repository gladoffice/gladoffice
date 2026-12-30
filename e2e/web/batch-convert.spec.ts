// SPDX-License-Identifier: Apache-2.0
// Batch convert (docs/spec/conversions.md, 10; shell.md, Batch convert page): files of every
// kind converted one at a time through each editor's own Save As or Export into one ZIP.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { fallbackFileApis, pickMenu, repoRoot } from './helpers'

test.setTimeout(300_000)

const fixture = (name: string) =>
  readFileSync(resolve(repoRoot, 'e2e/fixtures/conversion-matrix', name))

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** whether this browser's canvas writes WebP (Safari's writes a PNG instead), as image-batch.spec.ts asks */
const writesWebp = (page: Page) =>
  page.evaluate(async () => {
    const canvas = new OffscreenCanvas(1, 1)
    canvas.getContext('2d') // Chromium will not encode a canvas without a context
    try {
      return (await canvas.convertToBlob({ type: 'image/webp' })).type === 'image/webp'
    } catch {
      return false
    }
  })

test('Batch convert turns a DOCX, an XLSX, a PNG and an MP3 into one ZIP and reports a skipped file', async ({
  page,
  browserName,
}) => {
  await page.goto('/#/convert')
  const webp = await writesWebp(page)
  const picture = webp ? 'webp' : 'png'
  // the JS heap (main page and its same-site hidden frames share one isolate) before the
  // batch, while each file converts, and after it with a garbage collection: Chromium's
  // DevTools metrics, precise where performance.memory is bucketed (conversions.md, 10.3)
  const cdp = browserName === 'chromium' ? await page.context().newCDPSession(page) : undefined
  const heap = async () => {
    if (!cdp) return 0
    const { metrics } = (await cdp.send('Performance.getMetrics')) as {
      metrics: { name: string; value: number }[]
    }
    return metrics.find((metric) => metric.name === 'JSHeapUsedSize')?.value ?? 0
  }
  if (cdp) {
    await cdp.send('Performance.enable')
    await cdp.send('HeapProfiler.collectGarbage')
  }
  const samples: { at: string; heap: number }[] = [{ at: 'start', heap: await heap() }]
  let sampling = true
  const sampler = (async () => {
    while (sampling && cdp) {
      const line = await page
        .evaluate(() => document.querySelector('[data-convert-progress]')?.textContent?.trim())
        .catch(() => undefined)
      const value = await heap()
      const last = samples.at(-1)!
      if (line && last.at !== line) samples.push({ at: line, heap: value })
      else if (line && value > last.heap) last.heap = value
      await page.waitForTimeout(100)
    }
  })()

  await page.locator('[data-convert-input]').setInputFiles([
    { name: 'matrix.docx', mimeType: '', buffer: fixture('matrix.docx') },
    { name: 'matrix.xlsx', mimeType: '', buffer: fixture('matrix.xlsx') },
    { name: 'pic.png', mimeType: 'image/png', buffer: fixture('pic.png') },
    { name: 'tone.mp3', mimeType: 'audio/mpeg', buffer: fixture('viewers/tone.mp3') },
    { name: 'blob.bin', mimeType: 'application/octet-stream', buffer: Buffer.from([0, 1, 2, 3]) },
  ])
  await expect(page.locator('[data-convert-files] li')).toHaveCount(5)
  // four categories: a format per type
  await expect(page.locator('[data-convert-mode="per-type"]')).toBeChecked()
  await pickMenu(page.locator('[data-convert-target="docs"]'), 'pdf')
  await pickMenu(page.locator('[data-convert-target="sheets"]'), 'csv')
  await pickMenu(page.locator('[data-convert-target="images"]'), picture)
  await pickMenu(page.locator('[data-convert-target="audio"]'), 'wav')

  const download = page.waitForEvent('download', { timeout: 280_000 })
  await page.locator('[data-convert-run]').click()
  // progress shows at once, with the file's name; it counts the files started, and the
  // picture starts beside the first document (native-compute.md, Multi-core batch)
  await expect(page.locator('[data-convert-progress]')).toContainText(/[1-4] of 4/)
  const file = await download
  expect(file.suggestedFilename()).toBe('converted.zip')
  const entries = unzipSync(new Uint8Array(readFileSync((await file.path())!)))
  expect(Object.keys(entries).sort()).toEqual(
    ['matrix.pdf', 'matrix.csv', `pic.${picture}`, 'tone.wav'].sort(),
  )
  const text = (name: string, length = 8) =>
    Buffer.from(entries[name]!.subarray(0, length)).toString('latin1')
  expect(text('matrix.pdf', 5)).toBe('%PDF-')
  expect(Buffer.from(entries['matrix.csv']!).toString('utf8')).toContain(',')
  if (webp) expect(text(`pic.${picture}`, 12).slice(8)).toBe('WEBP')
  else expect(text(`pic.${picture}`, 4).slice(1)).toBe('PNG')
  expect(text('tone.wav', 4)).toBe('RIFF')
  // the skipped file, with its reason
  const skipped = page.locator('[data-convert-skipped]')
  await expect(skipped).toContainText('blob.bin')
  await expect(skipped).toContainText('Cannot be converted')
  await expect(page.locator('[data-convert-cancel]')).toHaveCount(0)

  // after the last file the hidden hosts are gone and the heap is back near its start
  await expect(
    page.locator('iframe[aria-hidden="true"][inert], [inert][aria-hidden="true"]'),
  ).toHaveCount(0)
  sampling = false
  await sampler
  if (cdp) await cdp.send('HeapProfiler.collectGarbage')
  samples.push({ at: 'end', heap: await heap() })
  const heapLine = samples
    .map(({ at, heap: value }) => `${at}: ${(value / 2 ** 20).toFixed(1)} MB (peak)`)
    .join('; ')
  test.info().annotations.push({ type: 'heap', description: heapLine })
  // the measured memory per file goes into the run's log (TODO.md records it)
  console.log(`heap: ${heapLine}`)
  if (samples[0]!.heap)
    expect
      .soft(samples.at(-1)!.heap - samples[0]!.heap, 'heap growth after the batch')
      .toBeLessThan(50 * 2 ** 20)
})

test('a picture resized by percent and saved as JPEG comes out at that size', async ({ page }) => {
  await page.goto('/#/convert')
  // 40 × 30 px
  await page
    .locator('[data-convert-input]')
    .setInputFiles([{ name: 'pic.png', mimeType: 'image/png', buffer: fixture('pic.png') }])
  await expect(page.locator('[data-convert-files] li')).toHaveCount(1)
  await page.locator('[data-convert-mode="all"]').check()
  await pickMenu(page.locator('[data-convert-all-target]'), 'jpg')
  await page.locator('[data-convert-resize]').click()
  await page.locator('.menu-select-drop [role="option"][data-value="percent"]').click()
  await page.locator('[data-convert-percent]').fill('50')
  await page.locator('[data-convert-percent]').dispatchEvent('change')
  const download = page.waitForEvent('download', { timeout: 120_000 })
  await page.locator('[data-convert-run]').click()
  const file = await download
  expect(file.suggestedFilename()).toBe('pic.jpg')
  const jpeg = readFileSync((await file.path())!)
  expect(jpeg.subarray(0, 3).toString('hex')).toBe('ffd8ff')
  // the frame header (SOF0/SOF2) holds the height and width
  let at = 2
  while (at < jpeg.length && ![0xc0, 0xc2].includes(jpeg[at + 1]!))
    at += 2 + jpeg.readUInt16BE(at + 2)
  expect([jpeg.readUInt16BE(at + 7), jpeg.readUInt16BE(at + 5)]).toEqual([20, 15])
})

test('an SVG becomes a PDF, and a PDF behind a password is skipped at once with that reason', async ({
  page,
}) => {
  await page.goto('/#/convert')
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><path d="M0 0h40v20z"/></svg>'
  const locked = resolve(repoRoot, 'apps/pdf/tests/fixtures/encryption/AES-256.pdf')
  await page.locator('[data-convert-input]').setInputFiles([
    { name: 'locked.pdf', mimeType: 'application/pdf', buffer: readFileSync(locked) },
    { name: 'drawing.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) },
  ])
  await expect(page.locator('[data-convert-files] li')).toHaveCount(2)
  await pickMenu(page.locator('[data-convert-target="pdf"]'), 'docx')
  await pickMenu(page.locator('[data-convert-target="images"]'), 'pdf')
  // the page waits two minutes for an editor that says nothing
  const download = page.waitForEvent('download', { timeout: 110_000 })
  await page.locator('[data-convert-run]').click()
  const file = await download
  expect(file.suggestedFilename()).toBe('drawing.pdf')
  expect(
    readFileSync((await file.path())!)
      .subarray(0, 5)
      .toString('latin1'),
  ).toBe('%PDF-')
  const skipped = page.locator('[data-convert-skipped]')
  await expect(skipped).toContainText('locked.pdf')
  await expect(skipped).toContainText('protected with a password')
})

test('the Home card opens Batch convert at #/convert', async ({ page }) => {
  await page.goto('/')
  const card = page.locator('.create-card.convert')
  await expect(card).toHaveAttribute('href', '#/convert')
  await card.click()
  await expect(page).toHaveURL(/#\/convert$/)
  await expect(page.getByRole('heading', { name: 'Batch convert' })).toBeVisible()
  await expect(page.locator('[data-convert-input]')).toHaveCount(1)
  // Back to Home
  await page.getByRole('link', { name: 'Back to Home' }).click()
  await expect(card).toBeVisible()
})

test('#/convert?to=pdf preselects PDF for all', async ({ page }) => {
  await page.goto('/#/convert?to=pdf&from=docx')
  await expect(page.locator('[data-convert-mode="all"]')).toBeChecked()
  await expect(page.locator('[data-convert-all-target]')).toHaveAttribute('data-value', 'pdf')
  await expect(page.locator('[data-convert-input]')).toHaveAttribute('accept', '.docx')
  // the same query on the search, as a host redirect may leave it, then gone from the address
  await page.goto('/?to=pdf#/convert')
  await expect(page.locator('[data-convert-all-target]')).toHaveAttribute('data-value', 'pdf')
  await expect.poll(() => new URL(page.url()).search).toBe('')
})

test('/convert?to=pdf opens Batch convert with PDF chosen', async ({ page }) => {
  // the host's redirect keeps the query on the search; the app reads it, then drops it
  await page.goto('/convert?to=pdf')
  await expect(page).toHaveURL(/#\/convert$/)
  await expect(page.locator('[data-convert-all-target]')).toHaveAttribute('data-value', 'pdf')
  await expect.poll(() => new URL(page.url()).search).toBe('')
})
