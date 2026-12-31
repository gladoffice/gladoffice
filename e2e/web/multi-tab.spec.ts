// SPDX-License-Identifier: Apache-2.0
// One file in two browser tabs (two pages in one browser context, so one profile and one
// IndexedDB): each window keeps its own tabs and unsaved state, and both share the file's one
// recovery copy. docs/spec/shell.md, Recovery: "Saving, and discarding at close, remove only
// the recovery copy that tab wrote or opened from, atomically checking its contents; a copy
// another window wrote since is newer work and stays", and "Closing a clean tab removes only
// the last recovery copy written by that tab ... A copy written by another window survives."
// One window edits the file at a time (shell.md, Same file in several windows): the one that
// opened it first, until another takes editing over with Edit here. No live sync.
//
// The second window gets the same file (the same file id, so the same recovery copy) the way
// a reload does: it restores the session the first window stored (shell.md, Recovery: "Open
// tabs come back after a reload").
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis, recoveryBytes, savedSession } from './helpers'

const name = 'shared.txt'
const original = 'First line\n'
const firstMarker = 'Window A edit 4471'
const secondMarker = 'Window B edit 8812'

/** The recovery copy the shell stored for the file, as text; null when none. */
async function recoveryText(page: Page): Promise<string | null> {
  const bytes = await recoveryBytes(page, name)
  return bytes && new TextDecoder().decode(bytes)
}

/** The tabs of the stored session (shell.session), as the next window restores them. */
const sessionTabs = async (page: Page) => (await savedSession(page)).tabs

test('a second window opens while the first stores a very large recovery copy', async ({
  context,
  page,
}) => {
  await page.goto('/')
  await expect(page.locator('.create-grid')).toBeVisible()
  // a write that goes on, as of many parts: each request is made as the last one ends
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('gladoffice-browser-v1')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const store = open.result.transaction('settings', 'readwrite').objectStore('settings')
          const go = () => {
            store.get('none').onsuccess = go
            resolve()
          }
          go()
        }
      }),
  )
  const second = await context.newPage()
  await second.goto('/')
  await expect(second.locator('.create-grid')).toBeVisible()
})

/** The strip of a window whose file another window edits (shell.md, Same file in several windows). */
const openElsewhere = (page: Page) => page.locator('[data-open-elsewhere]')

/** Window A: the file dropped and shown, its tab stored in the session. */
async function openFirst(page: Page): Promise<void> {
  await dropFile(page, name, Buffer.from(original), 'text/plain')
  const code = await editor(page, 'code')
  await expect(code.locator('.cm-content')).toContainText('First line')
  await expect.poll(async () => (await sessionTabs(page)).map((tab) => tab.title)).toEqual([name])
}

/** Window B, in the same profile: it restores the stored session, so the same file's tab. */
async function openSecond(context: BrowserContext): Promise<Page> {
  const page = await context.newPage()
  await fallbackFileApis(page)
  await page.goto('/')
  await expect(page.locator('.tab', { hasText: name })).toHaveCount(1)
  // the first window edits the file, so this one shows it read-only
  await expect(openElsewhere(page)).toHaveCount(1)
  return page
}

/** Edit here in `page`: editing moves to it (shell.md, Same file in several windows). */
async function editHere(page: Page): Promise<void> {
  await page.bringToFront()
  await page.locator('.tab', { hasText: name }).click()
  await openElsewhere(page).getByRole('button', { name: 'Edit here', exact: true }).click()
  await expect(openElsewhere(page)).toHaveCount(0)
}

/** Type at the end of the shown file in `page` and wait for its recovery copy to hold it. */
async function typeAndCopy(page: Page, text: string): Promise<void> {
  await page.bringToFront()
  await page.locator('.tab', { hasText: name }).click()
  // only the window that edits the file types into it
  if (await openElsewhere(page).count()) await editHere(page)
  const code = await editor(page, 'code')
  await code.locator('.cm-content').click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(text)
  await expect(page.locator('.tab', { hasText: name })).toHaveClass(/is-dirty/)
  // the copy follows the edit within seconds (docs/spec/quality.md, Data safety)
  await expect
    .poll(async () => (await recoveryText(page))?.includes(text), { timeout: 20_000 })
    .toBe(true)
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

// shell.md, Recovery: "Open tabs come back after a reload. A tab comes back unsaved only if
// it was unsaved, or its recovery copy differs from its saved file."
test('a second window opens the tab another window edited, unsaved, with its edit', async ({
  page,
  context,
}) => {
  await openFirst(page)
  await typeAndCopy(page, firstMarker)
  await expect.poll(async () => (await sessionTabs(page))[0]?.dirty).toBe(true)
  const second = await openSecond(context)
  const tab = second.locator('.tab', { hasText: name })
  await expect(tab).toHaveClass(/is-dirty/)
  await tab.click()
  const code = await editor(second, 'code')
  await expect(code.locator('.cm-content')).toContainText(firstMarker)
})

// shell.md, Recovery: "Saving ... remove[s] only the recovery copy that tab wrote or opened
// from, atomically checking its contents; a copy another window wrote since is newer work and
// stays." (unit test: `saving keeps a newer recovery written by another window`)
test("a save in one window keeps the other window's newer recovery copy", async ({
  page,
  context,
}) => {
  await openFirst(page)
  const second = await openSecond(context)
  await typeAndCopy(page, firstMarker)
  // window B's copy replaces window A's: the same file, the same copy
  await typeAndCopy(second, secondMarker)
  expect(await recoveryText(page)).not.toContain(firstMarker)

  // window B edits now: window A takes editing back to save (B's copy is already written)
  await editHere(page)
  await expect(openElsewhere(second)).toHaveCount(1)
  const download = page.waitForEvent('download')
  await (await editor(page, 'code')).locator('.cm-content').press('ControlOrMeta+s')
  await download
  // the tab is clean only once its own copy is handled (save.ts removes it first)
  await expect(page.locator('.tab', { hasText: name })).not.toHaveClass(/is-dirty/)
  const kept = await recoveryText(page)
  expect(kept).toContain(secondMarker)
  expect(kept).not.toContain(firstMarker)
  // window A's save is not window B's: B's tab still holds unsaved work
  // (shell.md, Recovery: "Only a successful save clears a tab's unsaved state.")
  await expect(second.locator('.tab', { hasText: name })).toHaveClass(/is-dirty/)
  await expect((await editor(second, 'code')).locator('.cm-content')).toContainText(secondMarker)
})

// shell.md, Recovery: "Saving, and discarding at close, remove only the recovery copy that tab
// wrote or opened from ... a copy another window wrote since is newer work and stays."
// (unit test: `discarding keeps a newer recovery written by another window`)
test("discarding at close in one window keeps the other window's newer recovery copy", async ({
  page,
  context,
}) => {
  await openFirst(page)
  const second = await openSecond(context)
  await typeAndCopy(page, firstMarker)
  await typeAndCopy(second, secondMarker)

  await page.bringToFront()
  await page.locator('.tab', { hasText: name }).locator('.tab-close').click()
  await page
    .getByRole('dialog')
    .filter({ hasText: 'Save your changes?' })
    .getByRole('button', { name: 'Discard changes', exact: true })
    .click()
  // the tab goes once its discard has run
  await expect(page.locator('.tab')).toHaveCount(0)
  expect(await recoveryText(page)).toContain(secondMarker)
  await expect(second.locator('.tab', { hasText: name })).toHaveClass(/is-dirty/)
})

// shell.md, Recovery: "Closing a clean tab removes only the last recovery copy written by that
// tab, atomically checking its contents before removal. A copy written by another window
// survives." (acceptance: `closing a clean window preserves another window recovery`)
test("closing a clean tab in one window keeps the other window's recovery copy", async ({
  page,
  context,
}) => {
  await openFirst(page)
  const second = await openSecond(context)
  await typeAndCopy(second, secondMarker)

  await page.bringToFront()
  const tab = page.locator('.tab', { hasText: name })
  await expect(tab).not.toHaveClass(/is-dirty/)
  await tab.locator('.tab-close').click()
  // a clean tab closes without asking
  await expect(page.locator('.tab')).toHaveCount(0)
  await expect(page.getByRole('dialog').filter({ hasText: 'Save your changes?' })).toHaveCount(0)
  expect(await recoveryText(page)).toContain(secondMarker)
  await expect(second.locator('.tab', { hasText: name })).toHaveClass(/is-dirty/)
})

// shell.md, Same file in several windows: "A tab whose lock request is refused is read-only:
// a strip above the editor says ... with Edit here. ... Its Save and Save As are refused with
// a notice"
test('a file open in another window is read-only here with Edit here', async ({
  page,
  context,
}) => {
  await openFirst(page)
  const second = await openSecond(context)
  await second.locator('.tab', { hasText: name }).click()
  const strip = openElsewhere(second)
  await expect(strip).toContainText('This file is open in another window. It is read-only here.')
  await expect(strip.getByRole('button', { name: 'Edit here', exact: true })).toBeVisible()
  // the window that opened the file first edits it, without a strip
  await expect(openElsewhere(page)).toHaveCount(0)
  // Save is refused with a notice, and nothing is downloaded
  let downloaded = false
  second.on('download', () => (downloaded = true))
  await (await editor(second, 'code')).locator('.cm-content').press('ControlOrMeta+s')
  await expect(
    second.locator('#notices .notice').filter({ hasText: 'is open in another window' }),
  ).toBeVisible()
  expect(downloaded).toBe(false)
})

// shell.md, Same file in several windows: "Edit here ... asks for the lock with steal: true
// ... The window that held it ... becomes read-only with the same strip."
test('Edit here moves editing to this window and the other becomes read-only', async ({
  page,
  context,
}) => {
  await openFirst(page)
  const second = await openSecond(context)
  await editHere(second)
  await page.bringToFront()
  await expect(openElsewhere(page)).toContainText('This file is open in another window.')
  // the window that lost editing saves nothing
  await (await editor(page, 'code')).locator('.cm-content').press('ControlOrMeta+s')
  await expect(
    page.locator('#notices .notice').filter({ hasText: 'is open in another window' }),
  ).toBeVisible()
  // the window that took it over saves
  await second.bringToFront()
  const download = second.waitForEvent('download')
  await (await editor(second, 'code')).locator('.cm-content').press('ControlOrMeta+s')
  await download
  // and editing can move back
  await editHere(page)
  await expect(openElsewhere(second)).toHaveCount(1)
})

// shell.md, Same file in several windows: "Docs opens its Read mode", and a window without the
// editing right writes no recovery copy.
test("a Word file edited in another window takes no typing, and that window's recovery copy stays", async ({
  page,
  context,
}) => {
  const word = 'shared.docx'
  const bytes = await buildDocx({ bodyXml: '<w:p><w:r><w:t>First line</w:t></w:r></w:p>' })
  const copied = async () => {
    const copy = await recoveryBytes(page, word)
    return copy ? strFromU8(unzipSync(copy)['word/document.xml']!) : ''
  }
  await dropFile(
    page,
    word,
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  // not by `editor`, which waits for the File button: Read mode has none
  const body = (of: Page) =>
    of
      .frameLocator('.editor-panel:not([hidden]) iframe[data-editor-kind="docs"]')
      .locator('.ProseMirror')
      .first()
  const type = async (of: Page, text: string) => {
    await of.bringToFront()
    await body(of).getByText('First line').click()
    await of.keyboard.press('End')
    await of.keyboard.type(text)
  }
  await editor(page, 'docs')
  await expect(body(page)).toContainText('First line')
  await type(page, ' ONE')
  await expect.poll(copied, { timeout: 40_000 }).toContain('ONE')

  const second = await context.newPage()
  await fallbackFileApis(second)
  await second.goto('/')
  await second.locator('.tab', { hasText: word }).click()
  await expect(openElsewhere(second)).toHaveCount(1)
  const theirs = body(second)
  await expect(theirs).toContainText('First line ONE', { timeout: 120_000 })
  await expect(theirs).toHaveAttribute('contenteditable', 'false')
  await type(page, ' TWO')
  await expect.poll(copied, { timeout: 40_000 }).toContain('TWO')

  await type(second, ' NOPE')
  // Escape leaves the Read mode the user chose, not this one
  await second.keyboard.press('Escape')
  await type(second, ' NOPE')
  await expect(theirs).not.toContainText('NOPE')
  await expect(theirs).toHaveAttribute('contenteditable', 'false')
  await second.close()
  expect(await copied()).toMatch(/ONE.*TWO/)

  // Edit here gives the right to edit
  const third = await context.newPage()
  await fallbackFileApis(third)
  await third.goto('/')
  await third.locator('.tab', { hasText: word }).click()
  await expect(body(third)).toContainText('TWO', { timeout: 120_000 })
  await openElsewhere(third).getByRole('button', { name: 'Edit here', exact: true }).click()
  await expect(body(third)).toHaveAttribute('contenteditable', 'true')
  await expect(body(page)).toHaveAttribute('contenteditable', 'false')
})
