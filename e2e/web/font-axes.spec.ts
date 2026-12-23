// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors.md, Font width and variable axes
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { createDocument, createText } from '../../packages/artboard/src/utils/factory'
import type { ArtboardDocument } from '../../packages/artboard/src/types'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'
import { independentlyReadPdfText } from './pdf-helpers'
import { GLAD_MIME, gladBytes, gladDocument } from './glad-file'

// opening a design, loading its fonts and exporting a PDF take 35-45 s on a shared machine
test.describe.configure({ timeout: 120_000 })

async function open(page: Page, doc: ArtboardDocument) {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, 'Axes.glad', gladBytes(doc), GLAD_MIME)
  return editor(page, 'design')
}

async function exportPdf(page: Page, info: TestInfo) {
  const frame = await editor(page, 'design')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export / }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export', exact: true })
  await dialog.getByTitle('Export as PDF', { exact: true }).click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  const path = info.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  return new Uint8Array(await readFile(path))
}

test('the weight and width popover styles the box and has no width without an axis', async ({
  page,
}, info) => {
  const doc = createDocument({ width: 1200, height: 600 })
  doc.pages[0]!.elements = [
    createText({ text: 'BÉTON', fontFamily: 'Archivo', fontSize: 96, x: 60, y: 60, width: 1000 }),
    createText({ text: 'Plain', fontFamily: 'Inter', fontSize: 48, x: 60, y: 360, width: 600 }),
  ]
  const [archivo, inter] = doc.pages[0]!.elements.map((el) => el.id)
  const frame = await open(page, doc)

  const box = frame.locator(`[data-el-id="${archivo}"]`).last()
  await box.click()
  await frame.getByRole('button', { name: 'Weight and width' }).click()
  const panel = frame.locator('[data-font-axes]')
  const [weight, width] = [
    panel.locator('input[type=range]').first(),
    panel.locator('input[type=range]').nth(1),
  ]
  // Archivo's hosted width axis: 62–125 %
  await expect(width).toHaveAttribute('min', '62')
  await expect(width).toHaveAttribute('max', '125')
  await width.fill('125')
  await weight.fill('900')
  const drawn = () =>
    box.evaluate((element) => {
      const style = getComputedStyle(element.querySelector('[style*="font-family"]') ?? element)
      return { stretch: style.fontStretch, weight: style.fontWeight, width: element.scrollWidth }
    })
  await expect.poll(drawn).toMatchObject({ stretch: '125%', weight: '900' })
  // the wide face is drawn: the word takes more room than at the normal width
  const wide = await box.evaluate(async (element) => {
    await document.fonts.ready
    const text = element.querySelector('[style*="font-family"]') ?? element
    const range = document.createRange()
    range.selectNodeContents(text)
    return range.getBoundingClientRect().width
  })
  await width.fill('100')
  await expect.poll(drawn).toMatchObject({ stretch: '100%' })
  const normal = await box.evaluate(async (element) => {
    await document.fonts.ready
    const text = element.querySelector('[style*="font-family"]') ?? element
    const range = document.createRange()
    range.selectNodeContents(text)
    return range.getBoundingClientRect().width
  })
  expect(wide).toBeGreaterThan(normal * 1.1)
  await width.fill('125')
  await page.keyboard.press('Escape')

  // a family without a width axis says so instead of a Width slider
  await frame.locator(`[data-el-id="${inter}"]`).last().click()
  await frame.getByRole('button', { name: 'Weight and width' }).click()
  await expect(frame.locator('[data-no-width-axis]')).toHaveText('This font has no width axis')
  await expect(frame.locator('[data-font-axes] input[type=range]')).toHaveCount(1)
  await page.keyboard.press('Escape')

  const saved = await saveDownload(page, info, 'axes.glad')
  const stored: any = await gladDocument(saved.bytes)
  expect(stored.pages[0].elements[0]).toMatchObject({ fontStretch: 125, fontWeight: 900 })
  expect(stored.pages[0].elements[1].fontStretch).toBeUndefined()
})

test('a wide Archivo headline exports to PDF in the wide face', async ({ page }, info) => {
  const doc = createDocument({ width: 1200, height: 600 })
  const headline = { text: 'WIDE', fontFamily: 'Archivo', fontWeight: 900, fontSize: 96, x: 60 }
  doc.pages[0]!.elements = [
    createText({ ...headline, fontStretch: 125, y: 60, width: 1000 }),
    createText({ ...headline, y: 300, width: 1000 }),
  ]
  await open(page, doc)
  const bytes = await exportPdf(page, info)
  const text = (await independentlyReadPdfText(bytes)).replace(/\s/g, '')
  expect(text).toContain('WIDEWIDE')
  const pdf = await PDFDocument.load(bytes)
  const programs = pdf.context.enumerateIndirectObjects().flatMap(([, object]) => {
    if (
      !(object instanceof PDFDict) ||
      object.get(PDFName.of('Type')) !== PDFName.of('FontDescriptor')
    )
      return []
    const program = object.lookup(PDFName.of('FontFile2'))
    return program instanceof PDFRawStream
      ? [fontkit.create(decodePDFRawStream(program).decode())]
      : []
  })
  // one subset per instance, pinned to its width: the wide one's W is wider
  const widths = programs
    .filter((font) => /Archivo/.test(font.postscriptName ?? '') && font.hasGlyphForCodePoint(0x57))
    .map((font) => font.glyphForCodePoint(0x57).advanceWidth / font.unitsPerEm)
  expect(widths).toHaveLength(2)
  expect(Math.max(...widths) / Math.min(...widths)).toBeGreaterThan(1.15)
})
