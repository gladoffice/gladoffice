// SPDX-License-Identifier: Apache-2.0
// The tab's saving ring means real work (docs/spec/shell.md, Saving shows on the tab; owner
// decision, 2026-11-14): no aria-busy while the Save-as-type dialog or the file picker is
// open, aria-busy while the file is written, and nothing at all after a cancelled picker.
// The picker and the file it returns are stubs the test resolves by hand.
import { expect, test, type Page } from '@playwright/test'

type Hooks = Window & {
  __picker?: { opened: boolean; pick(): void; cancel(): void }
  __writer?: { started: boolean; finish(): void }
}

/** a showSaveFilePicker that waits for the test, and a file whose write waits too */
async function heldPicker(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const hooks = window as Hooks
    ;(window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker = (options: {
      suggestedName?: string
    }) =>
      new Promise((resolve, reject) => {
        hooks.__picker = {
          opened: true,
          cancel: () => reject(new DOMException('The user aborted a request.', 'AbortError')),
          pick: () =>
            resolve({
              kind: 'file',
              name: options.suggestedName ?? 'Untitled.docx',
              queryPermission: async () => 'granted',
              // a new file from the save picker reads back empty (the newer-project check
              // reads the target before writing over it, gladaudio.md, Versions)
              getFile: async () => new File([], options.suggestedName ?? 'Untitled.docx'),
              createWritable: async () => ({
                write: () =>
                  new Promise<void>((done) => {
                    hooks.__writer = { started: true, finish: done }
                  }),
                close: async () => {},
              }),
            }),
        }
      })
  })
}

async function openSaveAs(page: Page) {
  await page.goto('/')
  await page.locator('.create-card.docs').click()
  const docs = page.frameLocator('iframe[data-editor-kind="docs"]')
  const tab = page.locator('[role="tab"][aria-selected="true"]')
  await expect(docs.locator('.gladoffice-file-menu-trigger')).toBeVisible({ timeout: 60_000 })
  await expect(tab).not.toHaveAttribute('aria-busy', 'true')
  await docs.locator('.gladoffice-file-menu-trigger').click()
  await docs.getByRole('menuitem', { name: /^Save As…/ }).click()
  const chooser = page.locator('#save-format-dialog')
  await expect(chooser).toBeVisible()
  // the Save-as-type dialog is open: the user chooses, nothing is saving yet
  await expect(tab).not.toHaveAttribute('aria-busy', 'true')
  await expect(tab.locator('.tab-saving')).toHaveCount(0)
  await chooser.getByRole('button', { name: 'Save', exact: true }).click()
  await page.waitForFunction(() => (window as Hooks).__picker?.opened)
  return tab
}

test('the tab is busy only while the file is written, not while the save type or the picker is open', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'only Chromium has showSaveFilePicker')
  test.setTimeout(120_000)
  await heldPicker(page)
  const tab = await openSaveAs(page)
  // the picker is open
  await expect(tab).not.toHaveAttribute('aria-busy', 'true')
  await expect(tab.locator('.tab-saving')).toHaveCount(0)
  await page.evaluate(() => (window as Hooks).__picker!.pick())
  await page.waitForFunction(() => (window as Hooks).__writer?.started)
  // the write runs
  await expect(tab).toHaveAttribute('aria-busy', 'true')
  await expect(tab.locator('.tab-saving')).toHaveAttribute('aria-label', 'Saving…')
  await page.evaluate(() => (window as Hooks).__writer!.finish())
  await expect(tab).not.toHaveAttribute('aria-busy', 'true')
  await expect(tab.locator('.tab-saving')).toHaveCount(0)
})

test('a cancelled picker leaves the tab with no busy ring and no notice', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'only Chromium has showSaveFilePicker')
  test.setTimeout(120_000)
  await heldPicker(page)
  const tab = await openSaveAs(page)
  // a real user takes longer than the broken-portal threshold (save-picker-fails.spec.ts)
  await page.waitForTimeout(700)
  await expect(tab).not.toHaveAttribute('aria-busy', 'true')
  await page.evaluate(() => (window as Hooks).__picker!.cancel())
  await page.waitForTimeout(300)
  await expect(tab).not.toHaveAttribute('aria-busy', 'true')
  await expect(tab.locator('.tab-saving')).toHaveCount(0)
  await expect(page.locator('#notices')).not.toContainText(/sav/i)
})
