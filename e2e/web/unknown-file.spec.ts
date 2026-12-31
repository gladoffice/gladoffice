// SPDX-License-Identifier: Apache-2.0
// Unknown files (docs/spec/conversions.md, Unknown files): a file no editor or viewer claims
// by its name opens where its bytes say, as text, or as hex; it is never just refused.
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { dropFile, editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** a 1×1 PNG, with valid chunk CRCs (Firefox refuses a picture whose IDAT CRC is wrong) */
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAX+XDSwAAAABJRU5ErkJggg==',
  'base64',
)

test('a binary file with an unknown extension opens as hex with the notice', async ({ page }) => {
  await page.goto('./')
  const bytes = Buffer.alloc(4096)
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 7) & 0xff
  bytes.write('GladOffice', 16, 'latin1')
  await dropFile(page, 'mystery.xyz', bytes, '')
  const root = await editor(page, 'hex')
  const notice = root.locator('[data-hex-notice]')
  await expect(notice).toContainText('This format cannot be opened; shown as hex')
  await expect(notice).toContainText('4.0 kB')
  await expect(notice).toContainText('Type: Unknown')
  await expect(root.locator('[data-hex-row]').first()).toContainText('00000000')
  await expect(root.locator('[data-hex-row]').nth(1)).toContainText('GladOffice')
  // virtualised: 256 rows in the file, only those on screen in the page
  expect(await root.locator('[data-hex-row]').count()).toBeLessThan(120)
  await root.getByRole('region', { name: 'Hex dump' }).focus()
  await page.keyboard.press('End')
  await expect(root.locator('[data-hex-row]').last()).toContainText('00000ff0')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('mystery.xyz')
})

test('hex digits typed overwrite the byte clicked, undo takes them back and Save writes them', async ({
  page,
}) => {
  await page.goto('./')
  const bytes = Buffer.alloc(64)
  await dropFile(page, 'mystery.xyz', bytes, '')
  const root = await editor(page, 'hex')
  const row = root.locator('[data-hex-row="1"]')
  // the third byte of the second row: characters 6 and 7 of 48
  const cells = row.locator('.hex-bytes')
  const box = (await cells.boundingBox())!
  await cells.click({ position: { x: (box.width * 7) / 48, y: box.height / 2 } })
  await expect(root.locator('[data-hex-at]')).toHaveText('12: 00')
  await page.keyboard.type('4a4B')
  await expect(row).toContainText('00 00 4a 4b 00')
  await expect(row).toContainText('..JK.')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(row).toContainText('00 00 4a 00 00')
  const download = page.waitForEvent('download')
  await root.locator('.gladoffice-file-menu-trigger').click()
  await root.locator('[data-command="file-menu.save"]').click()
  const file = await download
  expect(file.suggestedFilename()).toBe('mystery.xyz')
  bytes[18] = 0x4a
  expect(await readFile(await file.path())).toEqual(bytes)
})

test('a text file with a binary extension opens in Code & Text', async ({ page }) => {
  await page.goto('./')
  await dropFile(page, 'notes.bin', Buffer.from('plain words in a .bin file\n'), '')
  const code = await editor(page, 'code')
  await expect(code.locator('.cm-content')).toContainText('plain words in a .bin file')
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('a PNG named .dat opens in Image with a notice', async ({ page }) => {
  await page.goto('./')
  await dropFile(page, 'photo.dat', png, '')
  // before the editor is ready: the notice comes as the file opens and leaves after 7 s
  await expect(page.getByRole('status').filter({ hasText: 'looks like' })).toContainText(
    'photo.dat looks like a PNG file; opened with Image',
  )
  await editor(page, 'image')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('photo')
})
