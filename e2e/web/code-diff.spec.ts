// SPDX-License-Identifier: Apache-2.0
// Code & Text's diff view (docs/spec/editors/code-text.md, Compare): Version history's Compare
// with current, and File › Compare with file on disk. Chromium.
import { expect, test, type Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { editor, fallbackFileApis, fileMenuItem, openFile } from './helpers'

const dialog = (page: Page) => page.locator('#version-history-dialog')

async function typeAtEnd(page: Page, text: string) {
  const code = await editor(page, 'code')
  await code.locator('.cm-content').click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(text)
}

test('Version history compares a version with the open text', async ({ page }, testInfo) => {
  await fallbackFileApis(page)
  const path = testInfo.outputPath('notes.txt')
  await writeFile(path, 'first line\n')
  await page.goto('/')
  await openFile(page, path)
  await typeAtEnd(page, 'second line')
  const download = page.waitForEvent('download')
  await page.keyboard.press('ControlOrMeta+s')
  await download
  await typeAtEnd(page, '\nthird line')

  await fileMenuItem(page, /^Version history…/)
  await dialog(page).locator('.version-row').last().click()
  await dialog(page).getByRole('button', { name: 'Compare with current' }).click()
  const code = await editor(page, 'code')
  const diff = code.locator('.code-diff')
  await expect(diff.locator('.cm-mergeView')).toBeVisible()
  await expect(diff).toContainText(/Version of/)
  await expect(diff.locator('.cm-merge-a .cm-content')).toHaveText('first line')
  await expect(diff.locator('.cm-merge-b .cm-content')).toContainText('third line')
  await expect(diff.locator('.cm-merge-b .cm-changedLine').first()).toBeVisible()
  await diff.getByRole('button', { name: 'Close' }).focus()
  await page.keyboard.press('Escape')
  await expect(diff).toBeHidden()
  await expect(code.locator('.code-body .cm-content')).toContainText('third line')
})

test('File › Compare with file on disk shows the edits since the save', async ({
  page,
  browserName,
}) => {
  // the picker hands a real handle (the origin private file system, which IndexedDB can keep),
  // whose file the test then changes as another program would
  const writeDisk = (text: string) =>
    page.evaluate(async (text) => {
      const root = await navigator.storage.getDirectory()
      const writable = await (
        await root.getFileHandle('notes.txt', { create: true })
      ).createWritable()
      await writable.write(text)
      await writable.close()
    }, text)
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showOpenFilePicker', {
      configurable: true,
      value: async () => [
        await (await navigator.storage.getDirectory()).getFileHandle('notes.txt'),
      ],
    })
  })
  await page.goto('/')
  // the item is offered only with a file handle (code-text.md, Compare); a browser without
  // File System Access has none, and the stand-in handle needs a writable origin private
  // file system, which Playwright's WebKit lacks: none on Linux, and on macOS its ephemeral
  // context fails every write with UnknownError (docs/testing/e2e.md, WebKit on macOS)
  const refused = await page.evaluate(async () => {
    try {
      const root = await navigator.storage.getDirectory()
      await (await (await root.getFileHandle('probe', { create: true })).createWritable()).close()
      await root.removeEntry('probe')
      return null
    } catch (error) {
      return String(error)
    }
  })
  test.skip(
    browserName === 'webkit' && refused !== null,
    'no writable origin private file system for a stand-in file handle (Playwright WebKit)',
  )
  expect(refused, 'the origin private file system takes a write').toBeNull()
  await writeDisk('alpha\nbeta\n')
  await page.getByRole('button', { name: 'Open or drop a file', exact: false }).click()
  const code = await editor(page, 'code')
  await expect(code.locator('.cm-content')).toContainText('beta')
  await typeAtEnd(page, 'gamma')
  await writeDisk('alpha\nBETA\n')

  await fileMenuItem(page, /^Compare with file on disk…/)
  const diff = code.locator('.code-diff')
  await expect(diff).toContainText('File on disk')
  await expect(diff.locator('.cm-merge-a .cm-content')).toHaveText('alphaBETA')
  await expect(diff.locator('.cm-merge-b .cm-content')).toHaveText('alphabetagamma')
  await diff.getByRole('button', { name: 'Close' }).click()
  await expect(diff).toBeHidden()

  // a phone's width shows one column with the removed lines inline
  await page.setViewportSize({ width: 400, height: 800 })
  await fileMenuItem(page, /^Compare with file on disk…/)
  await expect(diff.locator('.cm-mergeView')).toHaveCount(0)
  await expect(diff.locator('.cm-deletedChunk')).toContainText('BETA')
})
