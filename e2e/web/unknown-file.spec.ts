// SPDX-License-Identifier: Apache-2.0
// Unknown files (docs/spec/conversions.md, Unknown files): a file no editor or viewer claims
// by its name opens where its bytes say, as text, or as hex; it is never just refused.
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
  // read-only: nothing to save as
  await root.locator('.gladoffice-file-menu-trigger').click()
  await expect(root.getByRole('menuitem', { name: /Save As/ })).toBeDisabled()
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('mystery.xyz')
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
