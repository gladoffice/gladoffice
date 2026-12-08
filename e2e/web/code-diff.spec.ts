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

test('File › Compare with file on disk shows the edits since the save', async ({ page }) => {
  // a picked file with a handle whose content the test changes as another program would
  await page.addInitScript(() => {
    const w = window as Window & { __disk?: string }
    w.__disk = 'alpha\nbeta\n'
    const handle = {
      kind: 'file',
      name: 'notes.txt',
      getFile: async () => new File([w.__disk!], 'notes.txt', { type: 'text/plain' }),
      createWritable: async () => ({
        write: async (data: Uint8Array) => (w.__disk = new TextDecoder().decode(data)),
        close: async () => {},
      }),
      queryPermission: async () => 'granted',
    }
    Object.defineProperty(window, 'showOpenFilePicker', {
      configurable: true,
      value: async () => [handle],
    })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Open or drop a file', exact: false }).click()
  const code = await editor(page, 'code')
  await expect(code.locator('.cm-content')).toContainText('beta')
  await typeAtEnd(page, 'gamma')
  await page.evaluate(() => ((window as Window & { __disk?: string }).__disk = 'alpha\nBETA\n'))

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
