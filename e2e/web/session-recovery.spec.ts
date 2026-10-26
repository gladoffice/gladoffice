// SPDX-License-Identifier: Apache-2.0
// Session recovery (docs/spec/shell.md): navigating to Home while tabs restore wins.
import { expect, test, type Page } from '@playwright/test'
import { dropFile, editor, fallbackFileApis } from './helpers'

/** Wait for the session write, which follows restoration and the user's navigation. */
async function savedActive(page: Page): Promise<string | undefined> {
  return page.evaluate(
    () =>
      new Promise<string | undefined>((resolve, reject) => {
        const open = indexedDB.open('gladoffice-browser-v1')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          const read = db.transaction('settings').objectStore('settings').get('shell.session')
          read.onerror = () => {
            db.close()
            reject(read.error)
          }
          read.onsuccess = () => {
            db.close()
            resolve(read.result?.value.active)
          }
        }
      }),
  )
}

test('a Home hash navigation during session recovery stays on Home', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, 'recovery.txt', Buffer.from('My saved session\n'), 'text/plain')
  const code = await editor(page, 'code')
  await expect(code.locator('.cm-content')).toContainText('My saved session')
  const tabUrl = page.url()
  await expect.poll(() => savedActive(page)).toBe(new URL(tabUrl).hash.slice(2))

  // Freeze animation frames before reload: recovery waits for Home's first paint.
  const now = new Date()
  await page.clock.install({ time: now })
  await page.clock.pauseAt(new Date(now.getTime() + 60_000))
  await page.reload()
  await expect(page.getByRole('button', { name: 'New Text', exact: true })).toBeVisible()
  await expect(page.locator('.tab')).toHaveCount(0)
  // A same-document navigation exercises the address bar's real hashchange handler.
  await page.goto('/#/home')
  await page.clock.resume()

  await expect(page.locator('.tab')).toHaveCount(1)
  await expect.poll(() => savedActive(page)).toBe('home')
  await expect(page).toHaveURL(/#\/home$/)
  await expect(page.getByRole('button', { name: 'New Text', exact: true })).toBeVisible()
  await expect(page.locator('.editor-panel:not([hidden])')).toHaveCount(0)
  await page.locator('.tab', { hasText: 'recovery.txt' }).click()
  const restored = await editor(page, 'code')
  await expect(restored.locator('.cm-content')).toContainText('My saved session')
  await page.goBack()
  await expect(page).toHaveURL(/#\/home$/)
  await expect(page.getByRole('button', { name: 'New Text', exact: true })).toBeVisible()
})
