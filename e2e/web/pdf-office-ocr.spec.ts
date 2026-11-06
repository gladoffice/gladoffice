// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type FrameLocator, type Page, type TestInfo } from '@playwright/test'
import { unzipSync, strFromU8 } from 'fflate'
import { fallbackFileApis } from './helpers'
import { inspectPdf, openPdf } from './pdf-helpers'
import { createBlankDocument } from '../../apps/pdf/src/engine/pdfium/create'
import {
  createTextObject,
  insertObject,
  generateContent,
} from '../../apps/pdf/src/engine/pdfium/objects'
import { rasterizePage } from '../../apps/pdf/src/engine/pdfium/redact'
import { extractPageText } from '../../apps/pdf/src/engine/pdfium/text'

async function openScan(page: Page, info: TestInfo) {
  const path = info.outputPath('scan.pdf')
  await inspectPdf(await createBlankDocument(2, { width: 400, height: 200 }), (doc) => {
    for (let index = 0; index < 2; index++) {
      insertObject(
        doc,
        index,
        createTextObject(
          doc,
          index === 0
            ? 'Scanned words become editable office text.'
            : 'Existing digital text stays intact.',
          { font: 'Helvetica', size: 14, color: { r: 0, g: 0, b: 0, a: 255 } },
          { x: 20, y: 120, anchor: 'left' },
        ),
      )
      generateContent(doc, index)
    }
    rasterizePage(doc, 0, 150)
    expect(extractPageText(doc, 0).trim()).toBe('')
    writeFileSync(path, doc.save())
  })
  const frame = await openPdf(page, path)
  await frame.getByTestId('tab-convert').click()
  return frame
}

async function exportOffice(page: Page, frame: FrameLocator, target: 'word' | 'powerpoint') {
  const download = page.waitForEvent('download')
  await frame.getByTestId(`convert-to-${target}`).click()
  const file = await download
  const path = test.info().outputPath(file.suggestedFilename())
  await file.saveAs(path)
  return unzipSync(readFileSync(path))
}

async function unchanged(page: Page, frame: FrameLocator) {
  await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveClass(/dirty/)
  await frame.getByTestId('convert-extract-text').click()
  await frame.getByTestId('extract-text-submit').click()
  const output = frame.getByTestId('extract-text-output')
  await expect(output).toHaveValue(/Existing digital text stays intact/)
  await expect(output).not.toHaveValue(/Scanned words/)
  await page.keyboard.press('Escape')
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('scanned PDF exports editable Word and PowerPoint using same-origin OCR', async ({
  page,
}, info) => {
  const external: string[] = []
  const models: string[] = []
  const origin = new URL(page.url()).origin
  // the template, picture and font sites are ours too (docs/spec/architecture.md)
  const ours = [
    process.env.GLADOFFICE_TEST_TEMPLATES_URL,
    ...(process.env.GLADOFFICE_TEST_IMAGES_URL?.split(',') ?? []),
    process.env.GLADOFFICE_TEST_FONTS_URL,
  ]
  page.on('request', (request) => {
    const url = request.url()
    if (ours.some((site) => site && url.startsWith(site))) return
    if (/^https?:/.test(url) && new URL(url).origin !== origin) external.push(url)
    if (request.url().includes('.traineddata')) models.push(request.url())
  })
  const frame = await openScan(page, info)
  const word = await exportOffice(page, frame, 'word')
  const document = strFromU8(word['word/document.xml']!)
  const text = document.replace(/<[^>]+>/g, '')
  expect(text).toContain('Scanned words become editable office text.')
  expect(text).toContain('Existing digital text stays intact.')
  expect(document).not.toContain('<w:vanish')
  expect(Object.keys(word).filter((name) => name.startsWith('word/media/'))).toEqual([])
  const slides = await exportOffice(page, frame, 'powerpoint')
  expect(strFromU8(slides['ppt/slides/slide1.xml']!).replace(/<[^>]+>/g, '')).toContain(
    'Scanned words become editable office text.',
  )
  expect(strFromU8(slides['ppt/slides/slide2.xml']!).replace(/<[^>]+>/g, '')).toContain(
    'Existing digital text stays intact.',
  )
  expect(Object.keys(slides).filter((name) => name.startsWith('ppt/media/'))).toEqual([])
  await unchanged(page, frame)
  expect(models.some((url) => url.includes('eng.traineddata'))).toBe(true)
  expect(external).toEqual([])
})

test('cancelling scanned PDF conversion leaves the PDF unchanged and allows retry', async ({
  page,
}, info) => {
  const frame = await openScan(page, info)
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/eng.traineddata.gz', async (route) => {
    await held
    await route.continue().catch(() => {})
  })
  const downloads: string[] = []
  page.on('download', (download) => downloads.push(download.suggestedFilename()))
  const requested = page.waitForRequest('**/eng.traineddata.gz')
  await frame.getByTestId('convert-to-word').click()
  await requested
  await frame.getByTestId('busy').getByRole('button', { name: 'Cancel' }).click()
  await expect(frame.getByTestId('busy')).toBeHidden()
  release()
  await page.unrouteAll({ behavior: 'wait' })
  await unchanged(page, frame)
  expect(downloads).toEqual([])
  const word = await exportOffice(page, frame, 'word')
  expect(strFromU8(word['word/document.xml']!).replace(/<[^>]+>/g, '')).toContain('Scanned words')
})

test('scanned meeting minutes export readable Word and PowerPoint documents', async ({
  page,
}, info) => {
  const path = info.outputPath('meeting-minutes-scan.pdf')
  await inspectPdf(
    readFileSync(resolve(__dirname, '../../apps/pdf/tests/fixtures/libreoffice-paragraphs.pdf')),
    (doc) => {
      for (let index = 0; index < doc.pageCount; index++) {
        rasterizePage(doc, index, 150)
        expect(extractPageText(doc, index).trim()).toBe('')
      }
      writeFileSync(path, doc.save())
    },
  )
  const frame = await openPdf(page, path)
  await frame.getByTestId('tab-convert').click()
  for (const target of ['word', 'powerpoint'] as const) {
    const files = await exportOffice(page, frame, target)
    const xml = strFromU8(files[target === 'word' ? 'word/document.xml' : 'ppt/slides/slide1.xml']!)
    const text = xml.replace(/<[^>]+>/g, '')
    expect(text).toContain('Annual Meeting Minutes')
    expect(text).toContain('The board met on Tuesday')
    expect(text).toContain('Code sample:')
    expect(xml).not.toMatch(/<w:vanish|<w:drawing|<p:pic/)
  }
  await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveClass(/dirty/)
})

test.describe('OCR failure recovery', () => {
  test.use({ serviceWorkers: 'block' })

  test('OCR asset failure reports an error and allows conversion retry', async ({ page }, info) => {
    const frame = await openScan(page, info)
    await page.route('**/eng.traineddata.gz', (route) => route.abort())
    await frame.getByTestId('convert-to-powerpoint').click()
    await expect(frame.getByText('This could not be completed. Try again.')).toBeVisible()
    await expect(frame.getByTestId('busy')).toBeHidden()
    await page.keyboard.press('Escape')
    await page.unrouteAll()
    await unchanged(page, frame)
    const slides = await exportOffice(page, frame, 'powerpoint')
    expect(strFromU8(slides['ppt/slides/slide1.xml']!).replace(/<[^>]+>/g, '')).toContain(
      'Scanned words',
    )
  })
})
