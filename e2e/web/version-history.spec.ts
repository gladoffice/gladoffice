// SPDX-License-Identifier: Apache-2.0
// Version history (docs/spec/version-history.md): every save keeps a version on this device;
// File › Version history… lists them, Preview opens one beside, Restore brings one back
// unsaved, and Docs compares one with the current document. Chromium, in the batch E2E run.
import { expect, test, type Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { editor, fallbackFileApis, fileMenuItem, openFile } from './helpers'

test.beforeEach(async ({ page }) => {
  // saves download, so no picker is needed; every save still keeps a version
  await fallbackFileApis(page)
})

const activeTab = (page: Page) => page.locator('.tab[aria-selected="true"]')
const dialog = (page: Page) => page.locator('#version-history-dialog')
const rows = (page: Page) => dialog(page).locator('.version-row')

async function save(page: Page) {
  const download = page.waitForEvent('download')
  await page.keyboard.press('ControlOrMeta+s')
  await download
  await expect(activeTab(page)).not.toHaveClass(/is-dirty/)
}

test('two saves list two versions; Restore brings back the first, unsaved; Preview opens a copy', async ({
  page,
}, testInfo) => {
  const path = testInfo.outputPath('notes.txt')
  await writeFile(path, 'first line')
  await page.goto('/')
  await openFile(page, path)
  const code = await editor(page, 'code')
  const text = code.locator('.cm-content')
  await expect(text).toContainText('first line')

  await text.click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(' and more')
  await save(page)
  // the first save also kept the file as it was opened
  await fileMenuItem(page, /^Version history…/)
  await expect(dialog(page)).toBeVisible()
  await expect(rows(page)).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toBeHidden()

  await text.click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(' again')
  await save(page)
  await fileMenuItem(page, /^Version history…/)
  await expect(rows(page)).toHaveCount(3)
  // the newest is chosen; choose the oldest, the file as opened
  await expect(rows(page).first().locator('input')).toBeChecked()
  await rows(page).last().click()

  // Preview: a copy in a new tab beside, named after the version's time
  await dialog(page).getByRole('button', { name: 'Preview' }).click()
  await expect(page.locator('.tab')).toHaveCount(2)
  await expect(activeTab(page)).toContainText(/notes \(.+\)/)
  await expect((await editor(page, 'code')).locator('.cm-content')).toHaveText('first line')
  await page.locator('.tab').first().click()

  // Restore: the tab comes back on the version, unsaved, and nothing was written
  await fileMenuItem(page, /^Version history…/)
  await rows(page).last().click()
  await dialog(page).getByRole('button', { name: 'Restore' }).click()
  await expect(activeTab(page)).toContainText('notes.txt')
  await expect(activeTab(page)).toHaveClass(/is-dirty/)
  await expect((await editor(page, 'code')).locator('.cm-content')).toHaveText('first line')
  // the version the file had stays in the list
  await fileMenuItem(page, /^Version history…/)
  await expect(rows(page)).toHaveCount(3)
})

test('Docs compares a version with the current document', async ({ page }) => {
  await page.goto('/new/doc')
  const docs = await editor(page, 'docs')
  const body = docs.locator('.ProseMirror').first()
  await body.click()
  await page.keyboard.type('Version one')
  await save(page)
  await body.click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(' and two')
  await save(page)

  await fileMenuItem(page, /^Version history…/)
  await expect(rows(page)).toHaveCount(2)
  await rows(page).last().click()
  await dialog(page).getByRole('button', { name: 'Compare with current' }).click()
  await expect(dialog(page)).toBeHidden()
  // Review › Compare's pane, with the version in place of a picked file
  await expect(docs.locator('.compare-pane')).toBeVisible()
  await expect(docs.locator('.compare-pane')).toContainText('Version one')
})

test('Version history follows a live language switch and names the preview in Chinese', async ({
  page,
}, testInfo) => {
  const path = testInfo.outputPath('notes.txt')
  await writeFile(path, 'first line')
  await page.goto('/')
  await openFile(page, path)
  const code = await editor(page, 'code')
  const text = code.locator('.cm-content')
  await expect(text).toHaveText('first line')

  await page.locator('#language-button').click()
  await page.getByRole('menuitemradio', { name: '简体中文', exact: true }).click()
  const file = code.locator('.gladoffice-file-menu-trigger')
  await expect(file).toHaveText('文件')
  await file.click()
  const history = code.getByRole('menuitem', { name: '版本历史记录…', exact: true })
  await expect(history).toBeVisible({ timeout: 10_000 })
  await history.click()
  await expect(dialog(page).getByRole('heading')).toHaveText('版本历史记录')
  await page.keyboard.press('Escape')

  await text.click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(' and more')
  await save(page)
  await file.click()
  await history.click()
  await expect(rows(page)).toHaveCount(2)
  await rows(page).last().click()
  await dialog(page).getByRole('button', { name: '预览', exact: true }).click()
  await expect(activeTab(page)).toContainText(/notes（.+）/)
  await expect((await editor(page, 'code')).locator('.cm-content')).toHaveText('first line')
})
