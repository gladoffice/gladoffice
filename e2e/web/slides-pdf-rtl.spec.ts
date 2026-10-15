// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createDocument, createText } from '../../packages/artboard/src/model'
import { extractPageText } from '../../apps/pdf/src/engine/pdfium/text'
import { dropFile, editor, fallbackFileApis } from './helpers'
import { independentlyReadPdfText, inspectPdf } from './pdf-helpers'

test('Slides PDF export preserves Arabic and Hebrew text in reading order', async ({
  page,
}, info) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const lines = [
    'مرحبا بالعالم',
    'שלום עולם',
    'فارسی اردو',
    'بِسْمِ الله',
    'Invoice 123: مرحبا (456) שלום',
    'می\u200cرود می\u200cروم',
  ]
  const doc = createDocument({ width: 1440, height: 1060 })
  doc.kind = 'deck'
  doc.pages[0]!.elements = lines.map((text, i) =>
    createText({
      text,
      fontFamily: 'Noto Sans',
      fontSize: 64,
      x: 80,
      y: 40 + i * 160,
      width: 1280,
    }),
  )
  await dropFile(
    page,
    'RTL.gladoffice',
    Buffer.from(JSON.stringify(doc)),
    'application/vnd.gladoffice+json',
  )
  const frame = await editor(page, 'slides')
  await expect(frame.getByText(lines[0]!).first()).toBeVisible()
  await frame.getByRole('button', { name: 'Export', exact: true }).first().click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle('Export as PDF').click()
  const next = page.waitForEvent('download', { timeout: 150_000 })
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  const path = info.outputPath('rtl-slide.pdf')
  await download.saveAs(path)
  const bytes = await readFile(path)
  const pdfjs = await independentlyReadPdfText(bytes)
  const pdfium = await inspectPdf(bytes, (document) => extractPageText(document, 0))
  for (const line of lines.slice(0, 3)) expect(pdfjs).toContain(line)
  for (const line of lines.slice(0, 4)) expect(pdfium).toContain(line)
  expect(pdfium).toContain(lines[5]!)
  // PDF.js can insert a space before a combining mark and omit spaces between
  // bidi runs. PDFium's base-direction guess cannot recover this mixed line.
  // PDF.js omits invisible formatting controls from its text content.
  for (const line of lines)
    expect(pdfjs.replace(/[\s\p{Cf}]/gu, '')).toContain(line.replace(/[\s\p{Cf}]/gu, ''))
  await info.attach('Exported RTL slide', { path, contentType: 'application/pdf' })
})
