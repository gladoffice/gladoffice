// SPDX-License-Identifier: Apache-2.0
// Recent files are listed without their bytes (docs/spec/shell.md, Recent files).
import { expect, test, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** Leaves the browser storage the first release left: files with no record beside them. */
async function storeAsBefore(page: Page, files: Record<string, string>): Promise<void> {
  await page.evaluate(
    (files) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('gladoffice-browser-v1', 1)
        open.onerror = () => reject(open.error)
        open.onupgradeneeded = () => {
          for (const store of ['files', 'handles', 'autosaves', 'settings'])
            open.result.createObjectStore(store)
        }
        open.onsuccess = () => {
          const db = open.result
          const tx = db.transaction(['files', 'settings'], 'readwrite')
          Object.entries(files).forEach(([name, text], index) => {
            const bytes = new TextEncoder().encode(text)
            const file = { id: name, name, bytes, mimeType: 'text/plain', lastModified: 1 }
            tx.objectStore('files').put({ id: name, file, accessedAt: index }, name)
          })
          tx.objectStore('settings').put({ value: ['first.txt'] }, 'shell.starred')
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onabort = () => reject(tx.error)
        }
      }),
    files,
  )
}

test('files an older app stored are listed, keep their stars and open', async ({ page }) => {
  // a page of the origin without the app, so only the older app has written the storage
  await page.route('**/before', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>before</title>' }),
  )
  await page.goto('/before')
  await storeAsBefore(page, { 'first.txt': 'the first text', 'second.txt': 'the second text' })
  await page.goto('/')
  const names = page.locator('.recent-file-name')
  await expect(names).toHaveText(['first.txt', 'second.txt'])
  await expect(page.getByRole('button', { name: 'Remove the star from “first.txt”' })).toBeVisible()
  await page.locator('.recent-file', { hasText: 'second.txt' }).click()
  const code = await editor(page, 'code')
  await expect(code.locator('.cm-content')).toContainText('the second text')
  // the same list from the records after a restart
  await page.reload()
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  await expect(names).toHaveText(['first.txt', 'second.txt'])
})

test('a file opens though browser storage is full, and the notice says so', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'only Chromium lets a test set the storage quota')
  await page.goto('/')
  await expect(page.locator('.empty-recents')).toBeVisible()
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Storage.overrideQuotaForOrigin', {
    origin: new URL(page.url()).origin,
    quotaSize: 1,
  })
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open or drop a file', exact: false }).click()
  await (
    await chooser
  ).setFiles({ name: 'big.txt', mimeType: 'text/plain', buffer: Buffer.from('still opens') })
  const code = await editor(page, 'code')
  await expect(code.locator('.cm-content')).toContainText('still opens')
  await expect(page.getByText('Browser storage is full.').first()).toBeVisible()
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  await expect(page.locator('.empty-recents')).toBeVisible()
})
