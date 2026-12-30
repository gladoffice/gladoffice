// SPDX-License-Identifier: Apache-2.0
import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { editor, fallbackFileApis, saveDownload } from './helpers'
import { inspectPdf, openPdf, samplePdf, saveAndReopenPdf } from './pdf-helpers'
import { extractImages } from '../../apps/pdf/src/engine/convert/extractImages'
import { addAttachment } from '../../apps/pdf/src/engine/pdfium/attachments'
import {
  createImageObject,
  generateContent,
  insertObject,
} from '../../apps/pdf/src/engine/pdfium/objects'
import { markAreaRedaction } from '../../apps/pdf/src/engine/pdfium/redact'
import { extractDocumentText } from '../../apps/pdf/src/engine/pdfium/text'

test('PDF paper dialog saves searchable vector pages at the selected landscape size', async ({
  page,
}, info) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const frame = await openPdf(page)
  await frame.getByTestId('tab-pages').click()
  await frame.getByTestId('layout-page-size').click()
  const dialog = frame.getByTestId('page-tools-dialog')
  await dialog.getByTestId('page-tools-paper').click()
  await dialog.locator('[role="option"][data-value="A5"]').click()
  await dialog.getByRole('combobox', { name: 'Orientation', exact: true }).click()
  await dialog.locator('[role="option"][data-value="landscape"]').click()
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(frame.getByTestId('busy')).toHaveCount(0)
  const saved = await saveAndReopenPdf(page, info, 'landscape-paper.pdf')
  const actual = await inspectPdf(saved.bytes, (doc) => ({
    pages: Array.from({ length: doc.pageCount }, (_, index) => doc.pageInfo(index)),
    text: extractDocumentText(doc),
  }))
  expect(actual.pages).toHaveLength(2)
  for (const size of actual.pages) expect(size).toMatchObject({ width: 595, height: 420 })
  expect(actual.text[0]).toContain('Sample page 1')
  expect(actual.text[1]).toContain('Sample page 2')
})

for (const mode of ['nup', 'grid'] as const) {
  test(`PDF ${mode} opens vector output in a new tab and retains the source`, async ({
    page,
  }, info) => {
    await fallbackFileApis(page)
    await page.goto('/')
    const source = await openPdf(page)
    const sourceTab = page.locator('.tab[aria-selected="true"]')
    const sourceId = await sourceTab.getAttribute('id')
    await source.getByTestId('tab-pages').click()
    await source.getByTestId(mode === 'nup' ? 'layout-nup' : 'layout-split-grid').click()
    const dialog = source.getByTestId('page-tools-dialog')
    await expect(
      dialog.getByText(
        'Form fields become page content in the result. The source keeps its editable fields.',
      ),
    ).toBeVisible()
    if (mode === 'nup') {
      await dialog.getByLabel('Pages per sheet', { exact: true }).fill('2')
      await dialog.getByRole('combobox', { name: 'Page sequence', exact: true }).click()
      await dialog.locator('[role="option"][data-value="vertical"]').click()
      await dialog.getByLabel('Show separator lines', { exact: true }).check()
    } else {
      await dialog.getByRole('combobox', { name: 'Pages per source page', exact: true }).click()
      await dialog.locator('[role="option"][data-value="4"]').click()
    }
    await dialog.getByRole('button', { name: 'Open result', exact: true }).click()
    await expect(page.locator('.tab')).toHaveCount(2)
    const result = await editor(page, 'pdf')
    await expect(result.getByTestId('page-count')).toContainText(mode === 'nup' ? '1' : '8')
    const saved = await saveDownload(page, info, `${mode}-result.pdf`)
    const output = await inspectPdf(saved.bytes, (doc) => ({
      count: doc.pageCount,
      text: extractDocumentText(doc).join('\n'),
      objects: Array.from({ length: doc.pageCount }, (_, index) => {
        const page = doc.page(index)
        return Array.from({ length: doc.m.FPDFPage_CountObjects(page) }, (_, object) =>
          doc.m.FPDFPageObj_GetType(doc.m.FPDFPage_GetObject(page, object)),
        )
      }),
    }))
    expect(output.count).toBe(mode === 'nup' ? 1 : 8)
    expect(output.text).toContain('Sample page 1')
    expect(output.text).toContain('Sample page 2')
    expect(output.objects.flat()).not.toContain(3)
    await page.locator(`[id="${sourceId}"]`).click()
    await expect(source.getByTestId('page-count')).toContainText('2')
    await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveClass(/is-dirty/)
    const original = await saveDownload(page, info, `${mode}-source.pdf`)
    expect(await inspectPdf(original.bytes, (doc) => doc.pageCount)).toBe(2)
    const text = await inspectPdf(original.bytes, extractDocumentText)
    expect(text[0]).toContain('Sample page 1')
    expect(text[1]).toContain('Sample page 2')
  })
}

/** Keeps the operations that the PDFium worker is asked for, and how each ended. */
const recordRuns = (page: Page) =>
  page.addInitScript(() => {
    const runs: string[] = []
    Object.assign(window, { pdfRuns: runs })
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (message, transfer) {
      if (message?.request?.type === 'run')
        this.addEventListener('message', ({ data }) => {
          if (data.id === message.id) runs.push(`${message.request.name}: ${data.error ?? 'done'}`)
        })
      post.call(this, message, transfer as StructuredSerializeOptions)
    }
  })
const runsOf = (frame: FrameLocator) =>
  frame.getByTestId('tab-pages').evaluate(() => (window as Window & { pdfRuns?: string[] }).pdfRuns)

test('Apply redactions runs in the PDFium worker and stores a photo as a JPEG', async ({
  page,
}, info) => {
  await fallbackFileApis(page)
  await recordRuns(page)
  await page.goto('/')
  const jpeg = new Uint8Array(
    await page.evaluate(async () => {
      const canvas = new OffscreenCanvas(200, 280)
      const context = canvas.getContext('2d')!
      context.fillStyle = 'red'
      context.fillRect(0, 0, 200, 280)
      const blob = await canvas.convertToBlob({ type: 'image/jpeg' })
      return [...new Uint8Array(await blob.arrayBuffer())]
    }),
  )
  const photo = info.outputPath('photo.pdf')
  await inspectPdf(readFileSync(samplePdf), (doc) => {
    const image = { jpeg, width: 200, height: 280 }
    insertObject(doc, 0, createImageObject(doc, 0, image, 0, 0, 595, 842))
    generateContent(doc, 0)
    markAreaRedaction(doc, 0, { left: 60, bottom: 700, right: 300, top: 800 })
    writeFileSync(photo, doc.save())
  })
  const frame = await openPdf(page, photo)
  await frame.getByTestId('tab-protect').click()
  await frame.getByTestId('protect-apply-redactions').click()
  await frame.getByTestId('apply-redactions-submit').click()
  await expect(frame.getByTestId('apply-redactions-dialog')).toHaveCount(0)
  expect(await runsOf(frame)).toEqual(['redact: done'])
  const saved = await saveDownload(page, info, 'photo-redacted.pdf')
  await inspectPdf(saved.bytes, async (doc) => {
    expect((await extractImages(doc, [0])).map(({ kind }) => kind)).toEqual(['jpeg'])
    const text = extractDocumentText(doc)
    expect(text[0]).not.toContain('Sample')
    expect(text[1]).toContain('Sample page 2')
  })
})

test('PDF operations on a large document run in the PDFium worker', async ({ page }, info) => {
  await fallbackFileApis(page)
  await recordRuns(page)
  const large = info.outputPath('large.pdf')
  await inspectPdf(readFileSync(samplePdf), (doc) => {
    addAttachment(doc, 'noise.bin', new Uint8Array(randomBytes(600_000)))
    writeFileSync(large, doc.save())
  })
  await page.goto('/')
  const frame = await openPdf(page, large)
  const runs = () => runsOf(frame)
  await frame.getByTestId('tab-pages').click()
  await frame.getByTestId('layout-reverse').click()
  await expect.poll(runs).toEqual(['reorder: done'])
  await expect(frame.getByTestId('busy')).toHaveCount(0)
  await frame.getByTestId('layout-page-size').click()
  const dialog = frame.getByTestId('page-tools-dialog')
  await dialog.getByTestId('page-tools-submit').click()
  await expect(dialog).toHaveCount(0)
  await expect(frame.getByTestId('busy')).toHaveCount(0)
  await frame.getByTestId('layout-nup').click()
  await dialog.getByTestId('page-tools-submit').click()
  await expect(page.locator('.tab')).toHaveCount(2)
  const result = await editor(page, 'pdf')
  await expect(result.getByTestId('page-count')).toContainText('1')
  const saved = await saveDownload(page, info, 'large-nup.pdf')
  const text = await inspectPdf(saved.bytes, extractDocumentText)
  expect(text[0]).toContain('Sample page 1')
  expect(text[0]).toContain('Sample page 2')
  expect(await runs()).toEqual(['reorder: done', 'pageSize: done', 'nup: done'])
})

test('PDF page tool dialogs keep every field and action reachable on narrow RTL layouts', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const frame = await openPdf(page)
  await frame.getByTestId('tab-pages').click()
  await frame.getByTestId('layout-nup').click()
  const dialog = frame.getByTestId('page-tools-dialog')
  await dialog.getByTestId('page-tools-count').fill('13')
  await page.locator('#language-button').click()
  // the bar's list; the narrow Menu holds the same list (docs/spec/shell.md, Narrow bar)
  await page.locator('.language-menu [role="menuitemradio"][lang="ar-SA"]').click()
  await expect(dialog).toHaveAttribute('dir', 'rtl')
  await expect(dialog.getByTestId('page-tools-count')).toHaveValue('13')
  await page.setViewportSize({ width: 320, height: 480 })
  await expect
    .poll(() =>
      dialog.evaluate((element) => {
        const view = element.ownerDocument.defaultView!
        const bounds = element.getBoundingClientRect()
        return (
          bounds.left >= 0 &&
          bounds.right <= view.innerWidth &&
          element.scrollWidth <= element.clientWidth + 1
        )
      }),
    )
    .toBe(true)
  for (const control of await dialog.locator('input,select,button').all()) {
    await control.scrollIntoViewIfNeeded()
    await expect(control).toBeVisible()
    expect(
      await control.evaluate((element) => {
        const view = element.ownerDocument.defaultView!
        const bounds = element.getBoundingClientRect()
        return (
          bounds.width > 0 &&
          bounds.left >= 0 &&
          bounds.right <= view.innerWidth &&
          bounds.top >= 0 &&
          bounds.bottom <= view.innerHeight
        )
      }),
    ).toBe(true)
  }
  await dialog.getByTestId('page-tools-count').focus()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})
