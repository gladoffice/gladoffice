// SPDX-License-Identifier: Apache-2.0
// A crash loses nothing a text file cannot hold (docs/spec/quality.md, Recovery copies): formatting
// comes back in a Word document of its own, and characters the encoding lacks in the text itself.
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { openRibbonTab, revealRibbonControl } from './docs-ribbon-helpers'
import { dropFile, editor, fallbackFileApis, recoveryBytes, savedSession } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('a paragraph centred in a Markdown file comes back after a reload, in a Word document of its own', async ({
  page,
}) => {
  await dropFile(page, 'notes.md', Buffer.from('Centred line\n'), 'text/markdown')
  await editor(page, 'code')
  await page
    .locator('[data-editor-strip="markdown"]')
    .getByRole('button', { name: 'Edit as a document' })
    .click()
  const frame = await editor(page, 'docs')
  const line = frame.locator('.editor-scroll .tiptap p', { hasText: 'Centred line' })
  await line.click()
  await openRibbonTab(frame, 'home')
  const center = frame.getByRole('button', { name: /^Center \(/, includeHidden: true })
  await revealRibbonControl(frame, center)
  await center.click()
  await expect(line).toHaveCSS('text-align', 'center')
  await expect.poll(() => recoveryBytes(page, 'notes.docx'), { timeout: 30_000 }).not.toBeNull()
  await expect.poll(async () => (await savedSession(page)).tabs[0]?.dirty).toBe(true)

  await page.reload()
  const restored = await editor(page, 'docs')
  const content = restored.locator('.editor-scroll .tiptap')
  await expect(content.locator('p', { hasText: 'Centred line' })).toHaveCSS('text-align', 'center')
  await expect(page.locator('.tab')).toContainText('notes.docx')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  // Save writes the Word document, never the Markdown file
  const next = page.waitForEvent('download')
  await content.press('ControlOrMeta+s')
  const download = await next
  expect(download.suggestedFilename()).toBe('notes.docx')
  const xml = strFromU8(unzipSync(await readFile(await download.path()))['word/document.xml']!)
  expect(xml).toContain('<w:jc w:val="center"/>')
  expect(xml).toContain('Centred line')
})

test('text its encoding cannot hold comes back after a reload, and Save still writes no other encoding', async ({
  page,
}) => {
  // Windows-1252: the é is one byte
  const file = Buffer.from('Un café crème, déjà commandé.\r\n', 'latin1')
  await dropFile(page, 'menu.txt', file, 'text/plain')
  const code = await editor(page, 'code')
  const text = code.locator('.cm-content')
  await expect(text).toContainText('café crème')
  const encoding = code.locator('.code-encoding-picker')
  await encoding.click()
  await code.locator('.code-status-menu [data-group="save"] [data-value="windows-1252"]').click()
  await expect(encoding).toHaveText('Western')
  await text.click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type('東京')
  await expect
    .poll(async () => String(Buffer.from((await recoveryBytes(page, 'menu.txt')) ?? [])), {
      timeout: 30_000,
    })
    .toContain('東京')
  await expect.poll(async () => (await savedSession(page)).tabs[0]?.dirty).toBe(true)

  await page.reload()
  const restored = await editor(page, 'code')
  await expect(restored.locator('.cm-content')).toContainText('déjà commandé.')
  await expect(restored.locator('.cm-content')).toContainText('東京')
  await expect(restored.locator('.code-encoding-picker')).toHaveText('UTF-8 → Western')
  const downloads: string[] = []
  page.on('download', (download) => downloads.push(download.suggestedFilename()))
  await restored.locator('.cm-content').press('ControlOrMeta+s')
  await expect(restored.locator('.code-notice')).toContainText('Not saved')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  expect(downloads).toEqual([])
})
