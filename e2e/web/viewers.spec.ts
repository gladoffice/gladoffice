// SPDX-License-Identifier: Apache-2.0
// The viewers in the shell (docs/spec/viewers.md, Shell): Home's Other viewers card, a file
// routed straight to its viewer, and a viewer's File menu converting through Save As.
import { gzipSync, zipSync } from 'fflate'
import { expect, test } from '@playwright/test'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

const notes = zipSync({
  'notes/readme.txt': new TextEncoder().encode('Hello from a zip'),
  'notes/todo.md': new TextEncoder().encode('# Todo\n'),
})

test("Home's Other viewers card opens the viewers page", async ({ page }) => {
  await page.goto('./')
  await page.locator('.create-card.viewers').click()
  await expect(page).toHaveURL(/#\/viewers$/)
  const heading = page.getByRole('heading', { name: 'Other viewers' })
  await expect(heading).toBeVisible()
  await expect(page.locator('.viewer-choice')).toHaveCount(10)
  await expect(page.locator('.viewer-choice').first()).toContainText('.epub')
  // choosing a viewer asks for a file of its formats; cancelling leaves the page
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /^Archive/ }).click()
  await (await chooser).setFiles([])
  await expect(heading).toBeVisible()
  // Back returns Home, and so does the browser's Back from Home
  await page.getByRole('link', { name: 'Back to Home' }).click()
  await expect(page.locator('.create-card.viewers')).toBeVisible()
  await page.goBack()
  await expect(heading).toBeVisible()
})

test('a dropped zip opens in the Archive viewer without the viewers page', async ({ page }) => {
  await page.goto('./')
  await dropFile(page, 'notes.zip', Buffer.from(notes), 'application/zip')
  const root = await editor(page, 'archive')
  await expect(root).toContainText('readme.txt')
  await expect(page.getByRole('heading', { name: 'Other viewers' })).toHaveCount(0)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('notes.zip')
})

test("a viewer's File menu converts through Save As", async ({ page }, testInfo) => {
  await page.goto('./')
  await dropFile(page, 'notes.tar.gz', Buffer.from(gzipTar()), 'application/gzip')
  const root = await editor(page, 'archive')
  await root.locator('.gladoffice-file-menu-trigger').click()
  const items = root.getByRole('menuitem')
  await expect(items.filter({ hasText: /^Save$/ })).toHaveCount(0)
  await expect(items.filter({ hasText: /^New$/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  const { bytes, download } = await saveDownload(page, testInfo, 'notes.zip')
  expect(download.suggestedFilename()).toBe('notes.zip')
  expect([...bytes.subarray(0, 2)]).toEqual([0x50, 0x4b])
  // the tab stays on the file it opened
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('notes.tar.gz')
})

/** a tar.gz of one text file */
function gzipTar(): Uint8Array {
  const content = new TextEncoder().encode('Hello from a tar\n')
  const header = new Uint8Array(512)
  const put = (text: string, at: number) => header.set(new TextEncoder().encode(text), at)
  put('hello.txt', 0)
  put('0000644\0', 100)
  put('0000000\0', 108)
  put('0000000\0', 116)
  put(`${content.length.toString(8).padStart(11, '0')}\0`, 124)
  put('00000000000\0', 136)
  put('        ', 148)
  put('0', 156)
  put('ustar\0', 257)
  put('00', 263)
  const sum = header.reduce((total, byte) => total + byte, 0)
  put(`${sum.toString(8).padStart(6, '0')}\0 `, 148)
  const body = new Uint8Array(512)
  body.set(content)
  const tar = new Uint8Array(512 * 4)
  tar.set(header, 0)
  tar.set(body, 512)
  return gzipSync(tar)
}
