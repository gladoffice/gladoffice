// SPDX-License-Identifier: Apache-2.0
// Shell behaviours the parity audit found without a test (docs/spec/parity/shell-design.md).
import { expect, test, type Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { closeActive, editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

async function pickFiles(page: Page, paths: string[]): Promise<void> {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open file', exact: false }).click()
  await (await chooser).setFiles(paths)
}

const home = (page: Page) => page.getByRole('button', { name: 'GladOffice home' }).click()

test('the whole drop hint browses for files', async ({ page }) => {
  const hint = page.getByRole('button', { name: 'Browse files', exact: true })
  await expect(hint).toHaveAccessibleDescription(/A place for all your files/)
  // the title, far from the button-like label, opens the picker too
  const chooser = page.waitForEvent('filechooser')
  await hint.getByText('A place for all your files').click()
  expect(await chooser).toBeTruthy()
  await expect(page.locator('footer')).toHaveCount(0)
})

test('recent files: a count, search by name and a no-match state', async ({ page }, testInfo) => {
  const alpha = testInfo.outputPath('alpha notes.txt')
  const beta = testInfo.outputPath('beta.md')
  await writeFile(alpha, 'alpha')
  await writeFile(beta, '# beta')
  await pickFiles(page, [alpha, beta])
  await expect(page.locator('.tab')).toHaveCount(2)
  await home(page)
  await expect(page.locator('#recent-count')).toHaveText('2')
  const search = page.locator('#recent-search')
  await search.fill('ALPHA')
  await expect(page.locator('.recent-file-name')).toHaveText(['alpha notes.txt'])
  await search.fill('zzz')
  await expect(page.locator('.recent-file-name')).toHaveCount(0)
  await expect(page.getByText('Try another name.')).toBeVisible()
})

test('opening a file that is already open switches to its tab', async ({ page }, testInfo) => {
  const path = testInfo.outputPath('once.txt')
  await writeFile(path, 'only one tab')
  await pickFiles(page, [path])
  await editor(page, 'code')
  await home(page)
  await page.locator('#recent-list').getByRole('button').filter({ hasText: 'once.txt' }).click()
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('once.txt')
})

test('picking a file that is already open switches to its tab', async ({ page }, testInfo) => {
  // Without file handles the browser cannot tell two picks are one file; the
  // same name, time and size as the file a tab opened is that file.
  const path = testInfo.outputPath('twice.txt')
  await writeFile(path, 'picked twice')
  await pickFiles(page, [path])
  await editor(page, 'code')
  await home(page)
  await pickFiles(page, [path])
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('twice.txt')
  await expect(page.locator('.tab')).toHaveCount(1)
})

test('unsaved work marks the window title, guards leaving, and a save says where it went', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'New Text', exact: true }).click()
  const code = await editor(page, 'code')
  await code.locator('.cm-content').click()
  await page.keyboard.type('draft')
  await expect(page).toHaveTitle(/^• .+ · GladOffice$/)
  const guarded = () =>
    page.evaluate(() => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    })
  expect(await guarded()).toBe(true)
  const download = page.waitForEvent('download')
  await page.keyboard.press('ControlOrMeta+s')
  await download
  await expect(page.locator('#notices')).toContainText('Download started for')
  await expect(page).toHaveTitle(/^[^•].* · GladOffice$/)
  expect(await guarded()).toBe(false)
})

test('an editor can ask the shell for a new document', async ({ page }) => {
  await page.getByRole('button', { name: 'New Doc', exact: true }).click()
  const docs = await editor(page, 'docs')
  await docs
    .locator('body')
    .evaluate(() =>
      window.dispatchEvent(new CustomEvent('gladoffice-new-request', { detail: { kind: 'sheets' } })),
    )
  await editor(page, 'sheets')
  await expect(page.locator('.tab')).toHaveCount(2)
})

test.describe('without a service worker', () => {
  // page.route cannot see requests a service worker answers from its cache.
  test.use({ serviceWorkers: 'block' })

  test('an editor that does not start offers Try again', async ({ page }) => {
    await page.clock.install()
    await page.route('**/editor.html*', (route) => route.abort())
    await page.getByRole('button', { name: 'New Doc', exact: true }).click()
    await page.clock.fastForward(16_000)
    const retry = page.getByRole('button', { name: 'Try again', exact: true })
    await expect(retry).toBeVisible()
    await page.unroute('**/editor.html*')
    await retry.click()
    await page.clock.resume()
    await editor(page, 'docs')
    await closeActive(page)
  })
})

test('the header shows when the browser is offline', async ({ page, context }) => {
  const status = page.getByLabel('Connection status')
  await expect(status).not.toHaveText('Offline')
  await context.setOffline(true)
  await expect(status).toHaveText('Offline')
  await context.setOffline(false)
  await expect(status).not.toHaveText('Offline')
})

test('Clear history asks first, then empties the recent files', async ({ page }, testInfo) => {
  const notes = testInfo.outputPath('notes.txt')
  await writeFile(notes, 'notes')
  await pickFiles(page, [notes])
  await expect(page.locator('.tab')).toHaveCount(1)
  await closeActive(page)
  await expect(page.locator('#recent-count')).toHaveText('1')
  const clear = page.getByRole('button', { name: 'Clear history', exact: true })
  // declining keeps the list
  await clear.click()
  const dialog = page.getByRole('dialog', { name: 'Clear recent files?' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.locator('#recent-count')).toHaveText('1')
  await clear.click()
  await dialog.getByRole('button', { name: 'Clear history', exact: true }).click()
  await expect(page.locator('.recent-files li')).toHaveCount(0)
  await expect(clear).toHaveCount(0)
})
