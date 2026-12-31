// SPDX-License-Identifier: Apache-2.0
// Import of .ai and PDF in SVG Vector (docs/spec/svg-editor.md, Import of .ai and PDF): the
// menu's import opens each page in a tab of its own; an .ai dropped on Home opens in the editor.
import { expect, test } from '@playwright/test'
import { PDFDocument, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib'
import {
  dropFile,
  editor,
  fallbackFileApis,
  featureSvg,
  featureSvgOff,
  fileMenuItem,
} from './helpers'

test.skip(!featureSvg, featureSvgOff)

test.setTimeout(120_000)

/** a PDF of 200 × 100 pt pages, each one filled rectangle drawn by its content stream */
async function pdf(...contents: string[]): Promise<Buffer> {
  const doc = await PDFDocument.create()
  for (const content of contents) {
    const page = doc.addPage([200, 100])
    const bytes = new TextEncoder().encode(content)
    const stream = PDFRawStream.of(doc.context.obj({ Length: PDFNumber.of(bytes.length) }), bytes)
    page.node.set(PDFName.of('Contents'), doc.context.register(stream))
  }
  return Buffer.from(await doc.save())
}

test('File › Import Illustrator or PDF opens each page in its own tab', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.svg').click()
  await editor(page, 'svg')
  const chooser = page.waitForEvent('filechooser')
  await fileMenuItem(page, /^Import Illustrator or PDF…/)
  await (
    await chooser
  ).setFiles({
    name: 'Poster.pdf',
    mimeType: 'application/pdf',
    buffer: await pdf('1 0 0 rg 0 0 50 50 re f', '0 0 1 rg 0 0 20 20 re f'),
  })
  const tabs = page.locator('.tab')
  await expect(tabs.filter({ hasText: 'Poster 1' })).toHaveCount(1)
  await expect(tabs.filter({ hasText: 'Poster 2' })).toHaveCount(1)
  const svg = await editor(page, 'svg')
  await expect(svg.getByRole('img', { name: '200 by 100 artboard' })).toBeVisible()
})

test('an .ai dropped on Home opens in SVG Vector', async ({ page }) => {
  await page.goto('/')
  await dropFile(page, 'Logo.ai', await pdf('1 0 0 rg 0 0 50 50 re f'), 'application/postscript')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Logo')
  const svg = await editor(page, 'svg')
  await expect(svg.getByRole('img', { name: '200 by 100 artboard' })).toBeVisible()
})
