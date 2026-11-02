// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors.md, PDF ribbon and adding pages: Extract images and Select picking images.
import { readFileSync, writeFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { imagesToPdf } from '../../apps/pdf/src/engine/convert'
import { fallbackFileApis } from './helpers'
import { openPdf } from './pdf-helpers'

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47]

function solid(w: number, h: number, rgb: [number, number, number]) {
  const rgba = new Uint8Array(w * h * 4)
  for (let i = 0; i < w * h; i++) rgba.set([...rgb, 255], i * 4)
  return { width: w, height: h, rgba }
}

/** Two pages, each one picture filling the page. */
async function openPictures(page: Page, path: string) {
  writeFileSync(
    path,
    await imagesToPdf([solid(300, 200, [200, 30, 30]), solid(300, 200, [30, 160, 30])]),
  )
  return openPdf(page, path)
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('PDF extracts images from the current page only', async ({ page }, info) => {
  const frame = await openPictures(page, info.outputPath('pictures.pdf'))
  await frame.getByTestId('tab-convert').click()
  await frame.getByTestId('convert-extract-images').click()
  const dialog = frame.getByTestId('extract-images-dialog')
  await expect(dialog.getByTestId('extract-images-skip-small')).toBeChecked()
  await expect(dialog.getByTestId('extract-images-dedupe')).toBeChecked()
  await expect(dialog.getByTestId('extract-images-format-original')).toBeChecked()
  await dialog.locator('input[name="scope"][value="current"]').check()
  const download = page.waitForEvent('download')
  await dialog.getByTestId('extract-images-submit').click()
  const file = await download
  // one image is saved as itself, not as a ZIP
  expect(file.suggestedFilename()).toBe('page1-image1.png')
  const bytes = readFileSync(await file.path())
  expect(Array.from(bytes.subarray(0, 4))).toEqual(PNG_SIG)
})

test('PDF Select chooses an image and saves it with Save image as', async ({ page }, info) => {
  const frame = await openPictures(page, info.outputPath('pictures.pdf'))
  await frame.getByTestId('tool-select').click()
  const sheet = frame.getByTestId('page-0')
  await sheet.click()
  const outline = frame.getByTestId('image-selection-0')
  await expect(outline).toBeVisible()
  // the outline covers the picture, which fills the page
  const [box, pageBox] = await Promise.all([outline.boundingBox(), sheet.boundingBox()])
  expect(Math.abs(box!.width - pageBox!.width)).toBeLessThan(3)
  await sheet.click({ button: 'right' })
  await expect(frame.getByTestId('image-copy')).toBeVisible()
  const download = page.waitForEvent('download')
  await frame.getByTestId('image-save-as').click()
  const file = await download
  expect(file.suggestedFilename()).toBe('page1-image1.png')
  expect(Array.from(readFileSync(await file.path()).subarray(0, 4))).toEqual(PNG_SIG)
  // Escape clears the choice
  await page.keyboard.press('Escape')
  await expect(outline).toHaveCount(0)
})

test('PDF Save image as saves a picture whose menu item lies over empty paper', async ({
  page,
}, info) => {
  // Chromium's own picker: only within a click (transient activation), in the shell window.
  await page.addInitScript(() => {
    if (window !== window.top) return
    const w = window as Window & { __saved?: { name: string; size: number }[] }
    w.__saved = []
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async (options?: { suggestedName?: string }) => {
        if (!navigator.userActivation?.isActive)
          throw new DOMException('Must be handling a user gesture.', 'SecurityError')
        const name = options?.suggestedName ?? ''
        let size = 0
        return {
          kind: 'file',
          name,
          createWritable: async () => ({
            write: async (data: Uint8Array) => {
              size += data.byteLength
            },
            close: async () => {
              w.__saved!.push({ name, size })
            },
            abort: async () => {},
          }),
        }
      },
    })
  })
  await page.goto('/')
  // a wide, low picture in the middle of a portrait A4 page, white paper below it
  const path = info.outputPath('centred.pdf')
  writeFileSync(path, await imagesToPdf([solid(600, 100, [200, 30, 30])], { pageSize: 'a4' }))
  const frame = await openPdf(page, path)
  await frame.getByTestId('tool-select').click()
  const sheet = frame.getByTestId('page-0')
  const page0 = (await sheet.boundingBox())!
  await sheet.click({ position: { x: page0.width / 2, y: page0.height / 2 } })
  const outline = frame.getByTestId('image-selection-0')
  await expect(outline).toBeVisible()
  await outline.scrollIntoViewIfNeeded()
  const box = (await outline.boundingBox())!
  // pressed just above the picture's bottom edge: Copy lies on the picture, Save below it
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 12, { button: 'right' })
  const save = frame.getByTestId('image-save-as')
  await expect(save).toBeVisible()
  const item = (await save.boundingBox())!
  expect(item.y + item.height / 2).toBeGreaterThan(box.y + box.height)
  await save.click()
  await expect
    .poll(() => page.evaluate(() => (window as Window & { __saved?: unknown[] }).__saved))
    .toEqual([{ name: 'page1-image1.png', size: expect.any(Number) }])
  await expect(outline).toBeVisible()
})
