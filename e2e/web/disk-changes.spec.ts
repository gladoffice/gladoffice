// SPDX-License-Identifier: Apache-2.0
// A file another program changed (docs/spec/shell.md, A file changed on disk). The pickers
// answer with real handles of the origin private file system, which IndexedDB keeps, and the
// test writes the files there as another program would.
import { expect, test, type Page } from '@playwright/test'
import { closeActive, editor, fileMenuItem, recoveryBytes, savedSession } from './helpers'

const question = (page: Page) => page.locator('#confirm-dialog')
const activeTab = (page: Page) => page.locator('.tab[aria-selected="true"]')
// of the tab in front, whichever it is: a file opened again gets a new panel, and `editor()` stays
// on the one it found
const text = (page: Page) => page.locator('.editor-panel:not([hidden]) .cm-content')

const writeDisk = (page: Page, content: string) =>
  page.evaluate(async (content) => {
    const root = await navigator.storage.getDirectory()
    const file = await root.getFileHandle('notes.txt', { create: true })
    const writable = await file.createWritable()
    await writable.write(content)
    await writable.close()
  }, content)

/** every file on the disk, by name */
const disk = (page: Page) =>
  page.evaluate(async () => {
    const root = await navigator.storage.getDirectory()
    const files: Record<string, string> = {}
    for (const name of ['notes.txt', 'mine.txt']) {
      const handle = await root.getFileHandle(name).catch(() => undefined)
      if (handle) files[name] = await (await handle.getFile()).text()
    }
    return files
  })

test.beforeEach(async ({ page, browserName }) => {
  await page.addInitScript(() => {
    const handle = async (name: string, create = false) =>
      (await navigator.storage.getDirectory()).getFileHandle(name, { create })
    Object.assign(window, {
      showOpenFilePicker: async () => [await handle('notes.txt')],
      // as Chromium's own picker: only while a click counts
      showSaveFilePicker: async () => {
        if (!navigator.userActivation.isActive)
          throw new DOMException('Must be handling a user gesture', 'SecurityError')
        return handle('mine.txt', true)
      },
    })
  })
  await page.goto('/')
  // Playwright's WebKit has no writable origin private file system (code-diff.spec.ts)
  const refused = await writeDisk(page, 'monday').then(() => null, String)
  test.skip(browserName === 'webkit' && refused !== null, 'no stand-in file handle in this WebKit')
  expect(refused, 'the origin private file system takes a write').toBeNull()
  await page.getByRole('button', { name: 'Open or drop a file', exact: false }).click()
  await editor(page, 'code')
  await expect(text(page)).toHaveText('monday')
})

async function type(page: Page, added: string) {
  await editor(page, 'code')
  await text(page).click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(added)
  await expect(activeTab(page)).toHaveClass(/is-dirty/)
}

/** The person edits, another program changes the file, and Ctrl/⌘S asks. */
async function saveOverChange(page: Page) {
  await type(page, ', mine')
  await writeDisk(page, 'tuesday')
  await page.keyboard.press('ControlOrMeta+s')
  await expect(question(page)).toContainText('“notes.txt” was changed on disk by another program')
}

test('Save asks before it replaces a file changed on disk; Cancel writes nothing', async ({
  page,
}) => {
  await saveOverChange(page)
  await question(page).locator('.gladoffice-dialog-actions [value="cancel"]').click()
  await expect(question(page)).toBeHidden()
  expect(await disk(page)).toEqual({ 'notes.txt': 'tuesday' })
  await expect(activeTab(page)).toHaveClass(/is-dirty/)
  await expect(text(page)).toHaveText('monday, mine')
  // the next Save asks again; one pressed before the first has ended does nothing
  await expect(async () => {
    await page.keyboard.press('ControlOrMeta+s')
    await expect(question(page)).toBeVisible({ timeout: 1000 })
  }).toPass()
})

test('Replace writes over the changed file, and Version history keeps the replaced one', async ({
  page,
}) => {
  await saveOverChange(page)
  await question(page).getByRole('button', { name: 'Replace' }).click()
  await expect(activeTab(page)).not.toHaveClass(/is-dirty/)
  expect(await disk(page)).toEqual({ 'notes.txt': 'monday, mine' })
  await fileMenuItem(page, /^Version history…/)
  const history = page.locator('#version-history-dialog')
  await expect(history.locator('.version-row')).toHaveCount(2)
  await history.locator('.version-row').last().click()
  await history.getByRole('button', { name: 'Restore' }).click()
  await expect(text(page)).toHaveText('tuesday')
})

test('Enter in the question saves under another name and leaves the changed file', async ({
  page,
}) => {
  await saveOverChange(page)
  await expect(question(page).getByRole('button', { name: 'Save As' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(activeTab(page)).toContainText('mine.txt')
  await expect(activeTab(page)).not.toHaveClass(/is-dirty/)
  expect(await disk(page)).toEqual({ 'notes.txt': 'tuesday', 'mine.txt': 'monday, mine' })
})

test('a file only this tab changed saves again and again without a question', async ({ page }) => {
  for (const [added, saved] of [
    [' 1', 'monday 1'],
    [' 2', 'monday 1 2'],
  ] as const) {
    await type(page, added)
    await page.keyboard.press('ControlOrMeta+s')
    await expect(activeTab(page)).not.toHaveClass(/is-dirty/)
    expect(await disk(page)).toEqual({ 'notes.txt': saved })
  }
  await expect(question(page)).toBeHidden()
})

test('a tab without unsaved changes shows the file as it is on disk after a reload and when opened again', async ({
  page,
}) => {
  await expect.poll(async () => (await savedSession(page)).tabs.length).toBe(1)
  await writeDisk(page, 'tuesday')
  await page.reload()
  await editor(page, 'code')
  await expect(text(page)).toHaveText('tuesday')
  await writeDisk(page, 'wednesday')
  await fileMenuItem(page, /^Open…/)
  await expect(text(page)).toHaveText('wednesday')
  await expect(page.locator('.tab')).toHaveCount(1)
  // saved on what it shows: nothing to ask
  await type(page, ', mine')
  await page.keyboard.press('ControlOrMeta+s')
  await expect(activeTab(page)).not.toHaveClass(/is-dirty/)
  expect(await disk(page)).toEqual({ 'notes.txt': 'wednesday, mine' })
})

test('unsaved changes stay when the changed file is opened again and after a reload, and Save asks', async ({
  page,
}) => {
  await type(page, ', mine')
  await writeDisk(page, 'tuesday')
  await fileMenuItem(page, /^Open…/)
  await expect(page.locator('#notices')).toContainText('This tab keeps your unsaved changes')
  await expect(text(page)).toHaveText('monday, mine')
  await expect
    .poll(async () => String(Buffer.from((await recoveryBytes(page, 'notes.txt')) ?? [])))
    .toBe('monday, mine')
  await expect.poll(async () => (await savedSession(page)).tabs[0]?.dirty).toBe(true)

  await page.reload()
  await editor(page, 'code')
  await expect(text(page)).toHaveText('monday, mine')
  await text(page).click()
  await page.keyboard.press('ControlOrMeta+s')
  await expect(question(page)).toContainText('“notes.txt” was changed on disk by another program')
  expect(await disk(page)).toEqual({ 'notes.txt': 'tuesday' })
})

test('a file on a slow drive says that it is opening; Cancel opens nothing, and it opens later', async ({
  page,
}) => {
  await writeDisk(page, 'tuesday')
  await closeActive(page)
  await expect(page.locator('.tab')).toHaveCount(0)
  // a drive that goes on answering, a byte at a time, and never ends
  await page.evaluate(() => {
    const read = FileSystemFileHandle.prototype.getFile
    Object.assign(window, {
      driveIsFast: () => (FileSystemFileHandle.prototype.getFile = read),
    })
    FileSystemFileHandle.prototype.getFile = async function () {
      const file = await read.call(this)
      let timer = 0
      const stream = () =>
        new ReadableStream({
          start: (out) => {
            timer = window.setInterval(() => out.enqueue(new Uint8Array(1)), 200)
          },
          cancel: () => clearInterval(timer),
        })
      return Object.defineProperties(file, { stream: { value: stream }, size: { value: 1e6 } })
    }
  })
  const recent = page.locator('.recent-file', { hasText: 'notes.txt' })
  await recent.click()
  const notice = page.locator('.notice', { hasText: 'notes.txt: Opening…' })
  await notice.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(notice).toHaveCount(0)
  await expect(page.locator('.tab')).toHaveCount(0)

  await page.evaluate(() => (window as unknown as { driveIsFast(): void }).driveIsFast())
  await recent.click()
  await expect(text(page)).toHaveText('tuesday')
})
