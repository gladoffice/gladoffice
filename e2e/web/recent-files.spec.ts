// SPDX-License-Identifier: Apache-2.0
// Recent files are listed without their bytes (docs/spec/shell.md, Recent files).
import { writeFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { closeActive, dropFile, editor, fallbackFileApis, openFile } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/**
 * Leaves the browser storage the first release left: files with no record beside them. Those
 * `onDisk` are files of the origin private file system too, whose handles are real ones that
 * never ask for permission.
 */
async function storeAsBefore(
  page: Page,
  files: Record<string, string>,
  { starred = 'first.txt', onDisk = [] as string[] } = {},
): Promise<void> {
  // a page of the origin without the app, so only the older app has written the storage
  await page.route('**/before', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>before</title>' }),
  )
  await page.goto('/before')
  await page.evaluate(
    async ({ files, starred, onDisk }) => {
      const handles: Record<string, FileSystemFileHandle> = {}
      for (const name of onDisk) {
        const root = await navigator.storage.getDirectory()
        handles[name] = await root.getFileHandle(name, { create: true })
        const writable = await handles[name].createWritable()
        await writable.write(files[name]!)
        await writable.close()
      }
      // the copies are stored after the files were written
      const storedAt = Date.now()
      await new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('gladoffice-browser-v1', 1)
        open.onerror = () => reject(open.error)
        open.onupgradeneeded = () => {
          for (const store of ['files', 'handles', 'autosaves', 'settings'])
            open.result.createObjectStore(store)
        }
        open.onsuccess = () => {
          const db = open.result
          const tx = db.transaction(['files', 'handles', 'settings'], 'readwrite')
          Object.entries(files).forEach(([name, text], index) => {
            const bytes = new TextEncoder().encode(text)
            const file = { id: name, name, bytes, mimeType: 'text/plain', lastModified: 1 }
            tx.objectStore('files').put({ id: name, file, accessedAt: storedAt + index }, name)
            const handle = handles[name]
            if (handle) tx.objectStore('handles').put({ id: name, handle }, name)
          })
          tx.objectStore('settings').put({ value: [starred] }, 'shell.starred')
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onabort = () => reject(tx.error)
        }
      })
    },
    { files, starred, onDisk },
  )
}

/** the names of the files whose copy is stored, in order; `add` writes a record first */
const storedCopies = (page: Page, add?: { key: string; value: object }) =>
  page.evaluate(
    (add) =>
      new Promise<string[]>((resolve, reject) => {
        const open = indexedDB.open('gladoffice-browser-v1')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const tx = open.result.transaction(['files', 'settings'], 'readwrite')
          if (add) tx.objectStore('settings').put(add.value, add.key)
          const all = tx.objectStore('files').getAll()
          tx.oncomplete = () => {
            open.result.close()
            resolve(all.result.map((stored: { file: { name: string } }) => stored.file.name).sort())
          }
          tx.onabort = () => reject(tx.error)
        }
      }),
    add,
  )

/** the files some window of this browser shows, by their shared locks */
const openAnywhere = (page: Page) =>
  page.evaluate(async () => {
    const { held = [] } = await navigator.locks.query()
    return held.filter(({ name }) => name?.startsWith('gladoffice-open:')).map(({ name }) => name)
  })

test('files an older app stored are listed, keep their stars and open', async ({ page }) => {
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

test('over 1 GB the oldest copies go, and their files open from disk', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(
    browserName === 'webkit',
    "Playwright's WebKit has no writable origin private file system (docs/testing/e2e.md)",
  )
  const names = ['old.txt', 'lost.txt', 'open.txt', 'starred.txt', 'big.txt']
  await storeAsBefore(page, Object.fromEntries(names.map((name) => [name, `text of ${name}`])), {
    starred: 'starred.txt',
    onDisk: names.filter((name) => name !== 'big.txt'),
  })
  // 1 GB in the records' count, which is the only one; without a handle its copy never goes
  await storedCopies(page, {
    key: 'recent:big.txt',
    value: {
      id: 'big.txt',
      name: 'big.txt',
      mimeType: 'text/plain',
      lastModified: 1,
      size: 1024 ** 3,
      accessedAt: 1,
      storedAt: 1,
      head: new Uint8Array(),
    },
  })
  await page.goto('/')
  // the whole list: what the copies took before the new one
  await expect(page.getByRole('button', { name: 'Clear history' })).toBeVisible()
  expect(await storedCopies(page)).toEqual([...names].sort())

  const other = await context.newPage()
  await fallbackFileApis(other)
  await other.goto('/')
  await other.locator('.recent-file', { hasText: 'open.txt' }).click()
  await editor(other, 'code')
  await expect.poll(() => openAnywhere(page)).toEqual(['gladoffice-open:open.txt'])

  await page.bringToFront()
  await dropFile(page, 'new.txt', new TextEncoder().encode('new'), 'text/plain')
  await editor(page, 'code')
  await expect
    .poll(() => storedCopies(page))
    .toEqual(['big.txt', 'new.txt', 'open.txt', 'starred.txt'])

  // one that cannot be reached says so and stays listed
  await page.evaluate(async () => (await navigator.storage.getDirectory()).removeEntry('lost.txt'))
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  const lost = page.locator('.recent-file', { hasText: 'lost.txt' })
  await lost.click()
  await expect(page.getByText('Could not open “lost.txt”').first()).toBeVisible()
  await expect(lost).toBeVisible()
  // the other opens, and its copy is kept again
  await page.locator('.recent-file', { hasText: 'old.txt' }).click()
  const code = await editor(page, 'code')
  await expect(code.locator('.cm-content')).toContainText('text of old.txt')
  await expect.poll(() => storedCopies(page)).toContain('old.txt')
})

test('a file over 4 MiB is stored in parts and opens whole after a restart', async ({
  page,
}, info) => {
  await page.goto('/')
  const line = `${'0123456789'.repeat(10)}\n`
  const text = `${line.repeat(90_000)}the last line`
  // dropFile would serialize nine million individual numbers through Playwright.
  const path = info.outputPath('long.txt')
  await writeFile(path, text)
  await openFile(page, path)
  await editor(page, 'code')
  const stored = () =>
    page.evaluate(
      () =>
        new Promise<number[]>((resolve, reject) => {
          const open = indexedDB.open('gladoffice-browser-v1')
          open.onerror = () => reject(open.error)
          open.onsuccess = () => {
            const range = IDBKeyRange.lowerBound([])
            const all = open.result.transaction('settings').objectStore('settings').getAll(range)
            all.onsuccess = () => {
              open.result.close()
              resolve(all.result.map((part: Uint8Array) => part.length))
            }
          }
        }),
    )
  const part = 4 * 1024 ** 2
  await expect.poll(stored).toEqual([part, part, text.length - 2 * part])
  await page.reload()
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  await expect(page.locator('.recent-file-name')).toHaveText(['long.txt'])
  await page.locator('.recent-file', { hasText: 'long.txt' }).click()
  const code = await editor(page, 'code')
  await code.locator('.cm-content').click()
  await page.keyboard.press('ControlOrMeta+End')
  await expect(code.locator('.cm-content')).toContainText('the last line')
})

test('a viewer tells the other windows which file it shows until its tab closes', async ({
  page,
  context,
}) => {
  await page.goto('/')
  const other = await context.newPage()
  await other.goto('/')
  await page.bringToFront()
  const mail = 'From: a@example.com\r\nSubject: Hello\r\n\r\nText\r\n'
  await dropFile(page, 'note.eml', new TextEncoder().encode(mail), 'message/rfc822')
  await expect.poll(() => openAnywhere(other)).toHaveLength(1)
  await closeActive(page)
  await expect.poll(() => openAnywhere(other)).toEqual([])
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
