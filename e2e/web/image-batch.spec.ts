// SPDX-License-Identifier: Apache-2.0
// Batch convert… (docs/spec/conversions.md, 4): several pictures converted and resized in
// one go from the Image tab's File menu, exported as one ZIP.
import { readFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'
import { expect, test } from '@playwright/test'
import { unzipSync } from 'fflate'
import { editor, fallbackFileApis, fileMenuItem } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** a solid-colour RGB PNG with correct chunk CRCs (Firefox rejects a bad one) */
function solidPng(width: number, height: number, [r, g, b]: [number, number, number]): Buffer {
  const row = Buffer.alloc(1 + width * 3)
  for (let x = 0; x < width; x++) row.set([r, g, b], 1 + x * 3)
  const raw = Buffer.concat(Array.from({ length: height }, () => row))
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, crc])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

test('Batch convert turns two PNG files into a ZIP of WebP files', async ({ page }) => {
  await page.goto('/#/new/image')
  // the dialog offers WebP only where the canvas writes it (Safari's writes a PNG instead):
  // ask the page rather than assume by engine, and convert to PNG where it cannot
  const writesWebp = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(1, 1)
    canvas.getContext('2d') // Chromium will not encode a canvas without a context
    try {
      return (await canvas.convertToBlob({ type: 'image/webp' })).type === 'image/webp'
    } catch {
      return false
    }
  })
  const target = writesWebp ? 'webp' : 'png'
  const root = await editor(page, 'image')
  await fileMenuItem(page, /^Batch convert…/)
  const dialog = root.locator('[data-pe-dialog] [data-pe-batch]')
  await expect(dialog).toBeVisible()
  await dialog.locator('[data-pe-batch-input]').setInputFiles([
    { name: 'red.png', mimeType: 'image/png', buffer: solidPng(80, 40, [255, 0, 0]) },
    { name: 'blue.png', mimeType: 'image/png', buffer: solidPng(30, 60, [0, 0, 255]) },
  ])
  await expect(dialog.locator('[data-pe-batch-files] li')).toHaveCount(2)
  // the shared Selects: a trigger opens its list, a row picks
  await dialog.locator('[data-pe-batch-format]').click()
  await expect(dialog.locator('[role="option"][data-value="webp"]')).toHaveCount(writesWebp ? 1 : 0)
  await dialog.locator(`[role="option"][data-value="${target}"]`).click()
  // fit within 40 × 40: the first halves, the second shrinks to 20 × 40
  await dialog.locator('[data-pe-batch-resize]').click()
  await dialog.locator('[role="option"][data-value="fit"]').click()
  await dialog.locator('[data-pe-batch-width]').fill('40')
  await dialog.locator('[data-pe-batch-height]').fill('40')

  const next = page.waitForEvent('download')
  await dialog.locator('[data-pe-batch-run]').click()
  const download = await next
  expect(download.suggestedFilename()).toBe('images.zip')
  const entries = unzipSync(new Uint8Array(readFileSync((await download.path())!)))
  expect(Object.keys(entries)).toEqual([`red.${target}`, `blue.${target}`])
  for (const bytes of Object.values(entries)) {
    const head = Buffer.from(bytes.subarray(0, 16))
    if (target === 'webp') {
      expect(head.subarray(0, 4).toString('latin1')).toBe('RIFF')
      expect(head.subarray(8, 12).toString('latin1')).toBe('WEBP')
    } else expect([...head.subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47])
  }
  if (target === 'png') {
    const size = (b: Uint8Array) => [
      Buffer.from(b).readUInt32BE(16),
      Buffer.from(b).readUInt32BE(20),
    ]
    expect(size(entries['red.png']!)).toEqual([40, 20])
    expect(size(entries['blue.png']!)).toEqual([20, 40])
  }
  // nothing was skipped: the dialog closes after the export
  await expect(dialog).toHaveCount(0)
})
