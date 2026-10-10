// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import { fallbackFileApis, saveDownload } from './helpers'
import { inspectPdf, openPdf, samplePdf, saveAndReopenPdf } from './pdf-helpers'
import { PdfDocument } from '../../apps/pdf/src/engine/pdfium/document'
import { addHeaderFooter, addWatermark } from '../../apps/pdf/src/engine/pdfium/decorations'
import { readDecorationGroups } from '../../apps/pdf/src/engine/pdfium/decoration-groups'
import { extractDocumentText } from '../../apps/pdf/src/engine/pdfium/text'

test('PDF inserted watermark remains selectable after saving and reopening', async ({
  page,
}, info) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const frame = await openPdf(page)
  await frame.getByTestId('tab-layout').click()
  await frame.getByRole('button', { name: 'Watermark', exact: true }).click()
  await frame.getByTestId('watermark-text').fill('Session marker')
  await frame.getByTestId('watermark-submit').click()
  await expect(frame.getByRole('dialog')).toHaveCount(0)
  const saved = await saveAndReopenPdf(page, info, 'inserted-watermark.pdf')
  const groups = await inspectPdf(saved.bytes, readDecorationGroups)
  expect(groups).toHaveLength(1)
  expect(groups[0]!.kind).toBe('watermark')
  await saved.frame.getByTestId('tab-layout').click()
  await saved.frame.locator(`[data-decoration-id="${groups[0]!.id}"]`).first().click()
  await saved.frame
    .getByTestId('decoration-selection')
    .getByRole('button', { name: 'Remove', exact: true })
    .first()
    .click()
  await expect(saved.frame.locator(`[data-decoration-id="${groups[0]!.id}"]`)).toHaveCount(0)
  const removed = await saveDownload(page, info, 'removed-inserted-watermark.pdf')
  expect(await inspectPdf(removed.bytes, readDecorationGroups)).toEqual([])
  const text = await inspectPdf(removed.bytes, extractDocumentText)
  expect(text.join('\n')).not.toContain('Session marker')
  expect(text[0]).toContain('Sample page 1')
})

for (const kind of ['watermark', 'header-footer'] as const) {
  test(`PDF saved ${kind} can be selected and removed while retaining the other group`, async ({
    page,
  }, info) => {
    const source = await PdfDocument.open(new Uint8Array(await readFile(samplePdf)))
    let selectedId: string
    try {
      const style = { font: 'Helvetica' as const, size: 24, color: { r: 0, g: 0, b: 0, a: 255 } }
      await addWatermark(source, {
        kind: 'text',
        text: 'DRAFT',
        style,
        opacity: 0.3,
        rotation: 0,
        position: 'center',
        pages: [0, 1],
      })
      await addHeaderFooter(source, {
        header: { left: 'Retained header' },
        footer: { center: 'Retained footer' },
        margin: 30,
        style,
        pages: [0, 1],
      })
      selectedId = readDecorationGroups(source).find((group) => group.kind === kind)!.id
      await writeFile(info.outputPath('decorated-source.pdf'), source.save())
    } finally {
      source.dispose()
    }
    await fallbackFileApis(page)
    await page.goto('/')
    const frame = await openPdf(page, info.outputPath('decorated-source.pdf'))
    await frame.getByTestId('tab-layout').click()
    await frame.locator(`[data-decoration-id="${selectedId}"]`).first().click()
    await frame
      .getByTestId('decoration-selection')
      .getByRole('button', { name: 'Remove', exact: true })
      .first()
      .click()
    await expect(frame.getByTestId('busy')).toHaveCount(0)
    await expect(frame.locator(`[data-decoration-id="${selectedId}"]`)).toHaveCount(0)
    const saved = await saveDownload(page, info, 'removed-decoration.pdf')
    const result = await inspectPdf(saved.bytes, (doc) => ({
      groups: readDecorationGroups(doc),
      text: extractDocumentText(doc).join('\n'),
    }))
    expect(result.groups.map((group) => group.kind)).toEqual([
      kind === 'watermark' ? 'header-footer' : 'watermark',
    ])
    expect(result.text).toContain('Sample page 1')
    expect(result.text).toContain('Sample page 2')
    if (kind === 'watermark') {
      expect(result.text).not.toContain('DRAFT')
      expect(result.text).toContain('Retained header')
    } else {
      expect(result.text).not.toContain('Retained header')
      expect(result.text).not.toContain('Retained footer')
      expect(result.text).toContain('DRAFT')
    }
  })
}
