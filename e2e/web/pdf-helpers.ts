// SPDX-License-Identifier: Apache-2.0
import { expect, type FrameLocator, type Page, type TestInfo } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { configurePdfium } from '../../apps/pdf/src/engine/pdfium/module'
import { PdfDocument } from '../../apps/pdf/src/engine/pdfium/document'
import { closeActive, editor, openFile, repoRoot, saveDownload } from './helpers'

const pdfRequire = createRequire(resolve(repoRoot, 'apps/pdf/package.json'))
configurePdfium({ wasmBinary: readFileSync(pdfRequire.resolve('@embedpdf/pdfium/pdfium.wasm')) })

export const samplePdf = resolve(repoRoot, 'e2e/web/fixtures/pdf/sample.pdf')
export const scriptedPdf = resolve(repoRoot, 'e2e/web/fixtures/pdf/form-scripts.pdf')
export const subsetPdf = resolve(repoRoot, 'apps/pdf/tests/fixtures/subset-fonts.pdf')
export const chromiumPdf = resolve(repoRoot, 'apps/pdf/tests/fixtures/chromium-subset.pdf')
export const paragraphsPdf = resolve(repoRoot, 'apps/pdf/tests/fixtures/libreoffice-paragraphs.pdf')

export async function openPdf(page: Page, path = samplePdf): Promise<FrameLocator> {
  await openFile(page, path)
  await editor(page, 'pdf')
  // Keep this document's identity when another PDF tab opens later.
  const panel = await page.locator('.editor-panel:not([hidden])').getAttribute('id')
  const frame = page.frameLocator(`[id="${panel}"] iframe`)
  await expect(frame.getByTestId('page-0').locator('canvas').first()).toBeVisible()
  return frame
}

/** the status bar's zoom percentage (docs/spec/editors.md, PDF status bar zoom group) */
export const zoomPercent = (frame: FrameLocator) => frame.locator('[data-zoom-percent]')

/** type a zoom into the status bar's percentage, as a user does */
export async function setPdfZoom(frame: FrameLocator, percent: number) {
  await zoomPercent(frame).click()
  const field = frame.locator('[data-zoom-percent-field]')
  await field.fill(String(percent))
  await field.press('Enter')
  await expect(zoomPercent(frame)).toHaveText(`${percent}%`)
}

export async function inspectPdf<T>(
  bytes: Uint8Array,
  inspect: (document: PdfDocument) => T | Promise<T>,
  password?: string,
): Promise<T> {
  const document = await PdfDocument.open(bytes, password)
  try {
    return await inspect(document)
  } finally {
    document.dispose()
  }
}

export async function saveAndReopenPdf(page: Page, info: TestInfo, name: string) {
  const saved = await saveDownload(page, info, name)
  await closeActive(page)
  return { ...saved, frame: await openPdf(page, saved.path) }
}

/** Check saved text using a reader independent of the PDFium editing engine. */
export async function independentlyReadPdfText(bytes: Uint8Array): Promise<string> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: true, verbosity: 0 })
  try {
    const doc = await task.promise
    const pages: string[] = []
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      const content = await page.getTextContent()
      pages.push(
        content.items
          .map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : ''))
          .join(''),
      )
      page.cleanup()
    }
    return pages.join('\n')
  } finally {
    await task.destroy()
  }
}

/** PDF-space coordinates mapped into the outer page, including the island offset. */
export async function pageCoordinates(frame: FrameLocator) {
  const home = frame.getByTestId('tab-home')
  if ((await home.getAttribute('aria-selected')) !== 'true') await home.click()
  await frame.getByTestId('home-zoom').click()
  await frame.getByTestId('zoom-fit-page').click()
  const box = (await frame.getByTestId('page-0').boundingBox())!
  const scale = box.width / 595
  return { x: (x: number) => box.x + x * scale, y: (y: number) => box.y + (842 - y) * scale }
}

export async function dragPdf(
  page: Page,
  at: Awaited<ReturnType<typeof pageCoordinates>>,
  from: [number, number],
  to: [number, number],
) {
  await page.mouse.move(at.x(from[0]), at.y(from[1]))
  await page.mouse.down()
  await page.mouse.move(at.x(to[0]), at.y(to[1]), { steps: 10 })
  await page.mouse.up()
}
