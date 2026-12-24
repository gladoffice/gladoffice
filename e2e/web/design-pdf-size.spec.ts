// SPDX-License-Identifier: Apache-2.0
// PDF page size (docs/spec/editors/design.md, PDF and print page size): a design is CSS px,
// 96 to the inch, so its paper presets export at their real size; a deck keeps PowerPoint's
// slide size; the page picture keeps 288 dpi at the default 2× quality; the rulers read the
// same inches.
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib'
import { createDocument, createShape, createText } from '../../packages/artboard/src/utils/factory'
import type { ArtboardDocument, DocKind } from '../../packages/artboard/src/types'
import { dropFile, editor, fallbackFileApis } from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'
import { independentlyReadPdfText } from './pdf-helpers'

function paper(kind: DocKind, width: number, height: number): ArtboardDocument {
  const doc = { ...createDocument({ width, height, name: `${kind} ${width}x${height}` }), kind }
  doc.pages[0]!.elements = [
    createShape({ x: 40, y: 40, width: width - 80, height: height - 80, fill: '#c8341f' }),
  ]
  return doc
}

/** Opens the document, exports it as PDF with the dialog's defaults, returns the bytes. */
async function exportPdf(page: Page, info: TestInfo, doc: ArtboardDocument, name: string) {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, `${name}.glad`, gladBytes(doc), GLAD_MIME)
  const frame = await editor(page, doc.kind === 'deck' ? 'slides' : 'design')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export / }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export', exact: true })
  await dialog.getByTitle('Export as PDF', { exact: true }).click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const bytes = await (await next).createReadStream().then(async (stream) => {
    const chunks: Buffer[] = []
    for await (const chunk of stream) chunks.push(chunk as Buffer)
    return Buffer.concat(chunks)
  })
  // the click-through keeps the files (GLADOFFICE_PDF_SIZE_OUT)
  const out = process.env.GLADOFFICE_PDF_SIZE_OUT
  if (out) {
    mkdirSync(out, { recursive: true })
    writeFileSync(join(out, `${name}.pdf`), bytes)
  }
  writeFileSync(info.outputPath(`${name}.pdf`), bytes)
  return PDFDocument.load(new Uint8Array(bytes))
}

/** the first page's MediaBox in points and its page picture's dots per inch */
function measure(pdf: PDFDocument) {
  const page = pdf.getPage(0)
  const box = page.getMediaBox()
  const pictures = pdf.context
    .enumerateIndirectObjects()
    .map(([, object]) => object)
    .filter(
      (o): o is PDFRawStream =>
        o instanceof PDFRawStream && o.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'),
    )
  const width = (pictures[0]!.dict.get(PDFName.of('Width')) as PDFNumber).asNumber()
  return { width: box.width, height: box.height, dpi: width / (box.width / 72) }
}

test('an A4 design exports at A4: 595.28 × 841.89 pt', async ({ page }, info) => {
  const got = measure(await exportPdf(page, info, paper('design', 794, 1123), 'design-a4'))
  expect(Math.abs(got.width - 595.28)).toBeLessThanOrEqual(0.5)
  expect(Math.abs(got.height - 841.89)).toBeLessThanOrEqual(0.5)
  // the page picture is never coarser than before: 288 dpi at the default 2×
  expect(got.dpi).toBeGreaterThanOrEqual(287.5)
})

test("a deck's PDF page is its PowerPoint slide size", async ({ page }, info) => {
  const got = measure(await exportPdf(page, info, paper('deck', 1920, 1080), 'deck-16x9'))
  expect([got.width, got.height]).toEqual([960, 540])
  expect(got.dpi).toBeGreaterThanOrEqual(287.5)
})

test('a PDF writes capitalized and lowercase text as the browser shows it', async ({
  page,
}, info) => {
  const doc = paper('design', 794, 1123)
  const box = { x: 80, width: 600, fontSize: 32 }
  doc.pages[0]!.elements = [
    createText({ ...box, y: 80, text: "don't stop (now) well-known", textTransform: 'capitalize' }),
    createText({ ...box, y: 200, text: 'QUIET Words', textTransform: 'lowercase' }),
  ]
  const pdf = await exportPdf(page, info, doc, 'text-case')
  // innerText is the text in the case the browser draws
  const shown = await (
    await editor(page, 'design')
  )
    .locator('.artboard-viewport [data-el-type="text"]')
    .evaluateAll((els) => els.map((el) => (el as HTMLElement).innerText.trim()))
  expect(shown).toHaveLength(2)
  const text = (await independentlyReadPdfText(await pdf.save())).replace(/\s+/g, ' ')
  for (const line of shown) expect(text).toContain(line)
})

/** the inch labels of the page's top and side rulers, shown from the canvas menu */
async function rulerLabels(page: Page, doc: ArtboardDocument, name: string) {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, `${name}.glad`, gladBytes(doc), GLAD_MIME)
  const frame = await editor(page, doc.kind === 'deck' ? 'slides' : 'design')
  await frame.locator('.artboard-viewport').click({ button: 'right', position: { x: 8, y: 8 } })
  await frame.getByRole('menuitem', { name: 'Show ruler' }).click()
  await expect(frame.locator('[data-ruler]')).toBeVisible()
  return {
    top: await frame.locator('.ruler-top .tick-label').allTextContents(),
    side: await frame.locator('.ruler-side .tick-label').allTextContents(),
  }
}

test("a design's ruler is in real inches, a deck's in PowerPoint's", async ({ page }) => {
  test.slow()
  // A4 is 8.27 × 11.69 in: 4 in to each side of the centre across, 5 down
  const a4 = await rulerLabels(page, paper('design', 794, 1123), 'ruler-a4')
  expect(Math.max(...a4.top.map(Number))).toBe(4)
  expect(Math.max(...a4.side.map(Number))).toBe(5)
  // a 16:9 slide is 13.333 × 7.5 in
  const deck = await rulerLabels(page, paper('deck', 1920, 1080), 'ruler-deck')
  expect(Math.max(...deck.top.map(Number))).toBe(6)
  expect(Math.max(...deck.side.map(Number))).toBe(3)
})
