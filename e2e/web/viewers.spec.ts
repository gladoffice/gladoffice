// SPDX-License-Identifier: Apache-2.0
// The viewers in the shell (docs/spec/viewers.md, Shell): Home's Other viewers/editors card, a file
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

test("Home's Other viewers/editors card opens the viewers page", async ({ page }) => {
  await page.goto('./')
  await page.locator('.create-card.viewers').click()
  await expect(page).toHaveURL(/#\/viewers$/)
  const heading = page.getByRole('heading', { name: 'Other viewers/editors' })
  await expect(heading).toBeVisible()
  await expect(page.locator('.viewer-choice')).toHaveCount(12)
  await expect(page.locator('.viewer-choice').first()).toContainText('.srt')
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

test('the viewers page starts new subtitles and opens a subtitle file', async ({ page }) => {
  await page.goto('./#/viewers')
  const entry = page.getByRole('group', { name: 'Subtitle editor' })
  const chooser = page.waitForEvent('filechooser')
  await entry.getByRole('button', { name: 'Open file' }).click()
  const picker = await chooser
  expect(await picker.element().getAttribute('accept')).toContain('.srt')
  await picker.setFiles({
    name: 'film.srt',
    mimeType: 'application/x-subrip',
    buffer: Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nHello\n'),
  })
  await expect(await editor(page, 'subtitles')).toContainText('Hello')
  await page.goto('./#/viewers')
  await entry.getByRole('link', { name: 'New Subtitles' }).click()
  await expect(page.locator('.tab.subtitles')).toHaveCount(2)
})

test('a dropped zip opens in the Archive viewer without the viewers page', async ({ page }) => {
  await page.goto('./')
  await dropFile(page, 'notes.zip', Buffer.from(notes), 'application/zip')
  const root = await editor(page, 'archive')
  await expect(root).toContainText('readme.txt')
  await expect(page.getByRole('heading', { name: 'Other viewers/editors' })).toHaveCount(0)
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

test('a corrupt eml, ics or obj file shows the failure panel', async ({ page }) => {
  // bad bytes under the right extension (viewers.md, The viewer frame)
  const noise = Buffer.from([
    0x26, 0xe4, 0x5a, 0x57, 0x9c, 0xd8, 0x0a, 0xaf, 0xa1, 0xdb, 0xe8, 0x8d, 0x81, 0xcc, 0x96, 0x7d,
    0xcb, 0x13, 0xf0, 0xd1, 0x31, 0x5d, 0x61, 0x6c, 0xff, 0x45, 0xdc, 0x47, 0x3a, 0x4a,
  ])
  const files: [string, Buffer, string][] = [
    ['bad.eml', noise, 'message/rfc822'],
    ['bad.ics', Buffer.from('BEGIN:VCALENDAR\nthis is not'), 'text/calendar'],
    ['bad.obj', noise, 'model/obj'],
  ]
  await page.goto('./')
  for (const [name, bytes, type] of files) {
    await dropFile(page, name, bytes, type)
    const panel = page.locator('.editor-panel:not([hidden]) .editor-error')
    await expect(panel, name).toBeVisible({ timeout: 30_000 })
    await expect(panel, name).toContainText(name)
  }
})
