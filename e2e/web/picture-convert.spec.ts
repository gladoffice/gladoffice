// SPDX-License-Identifier: Apache-2.0
// The Picture tab's own writers and Image size (docs/spec/picture-editor.md, Full picture
// editor → Formats): a picture saves as ICO and as BMP, and Image size halves it.
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis, saveDownload } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('a picture saves as ICO and BMP', async ({ page }, testInfo) => {
  await page.goto('/#/new/picture')
  const root = await editor(page, 'picture')
  await expect(root.getByText('1200 × 800 px')).toBeVisible()
  const bmp = await saveDownload(page, testInfo, 'Untitled.bmp', 'bmp')
  expect(bmp.bytes.subarray(0, 2).toString('latin1')).toBe('BM')
  // 32 bits a pixel, 1200 × 800
  expect([bmp.bytes.readInt32LE(18), Math.abs(bmp.bytes.readInt32LE(22)), bmp.bytes.readUInt16LE(28)]).toEqual([1200, 800, 32])
  // the tab now edits the saved BMP, still the whole picture
  await expect((await editor(page, 'picture')).getByText('1200 × 800 px')).toBeVisible()
  const ico = await saveDownload(page, testInfo, 'Untitled.ico', 'ico')
  // an icon directory with four pictures: 16, 32, 48 and 256 (written as 0), each a PNG
  expect([...ico.bytes.subarray(0, 6)]).toEqual([0, 0, 1, 0, 4, 0])
  expect([0, 1, 2, 3].map((i) => ico.bytes[6 + i * 16])).toEqual([16, 32, 48, 0])
  const first = ico.bytes.readUInt32LE(6 + 12)
  expect([...ico.bytes.subarray(first, first + 4)]).toEqual([0x89, 0x50, 0x4e, 0x47])
  // and then the saved icon, whose largest picture is 256 px (docs/spec/shell.md: a Save As
  // in another format reopens the tab on the saved file)
  await expect((await editor(page, 'picture')).getByText('256 × 256 px')).toBeVisible()
})

test('Image size halves a picture', async ({ page }) => {
  await page.goto('/#/new/picture')
  const root = await editor(page, 'picture')
  await expect(root.getByText('1200 × 800 px')).toBeVisible()
  await root.locator('[data-pe-image-menu]').click()
  await root.locator('[data-pe-command-imageSize]').click()
  const dialog = root.locator('[data-pe-dialog] [data-pe-image-size]')
  await expect(dialog).toBeVisible()
  await dialog.locator('[data-pe-size-percent]').fill('50')
  await expect(dialog.locator('[data-pe-size-width]')).toHaveValue('600')
  await expect(dialog.locator('[data-pe-size-height]')).toHaveValue('400')
  await dialog.locator('[data-pe-size-ok]').click()
  await expect(root.getByText('600 × 400 px')).toBeVisible()
  // one undo step brings the size back
  await page.keyboard.press('Control+z')
  await expect(root.getByText('1200 × 800 px')).toBeVisible()
})
