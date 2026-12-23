// SPDX-License-Identifier: Apache-2.0
// Document properties › Info (docs/spec/document-info.md): edited in File › Document
// properties…, written on save, read again on open, in Docs, Sheets and Slides; Inspect
// document's Edit… opens the dialog. Chromium.
import { expect, test, type Page } from '@playwright/test'
import { join } from 'node:path'
import {
  chooseFileCommand,
  editor,
  fallbackFileApis,
  openFile,
  repoRoot,
  saveDownload,
  type IslandKind,
} from './helpers'

test.beforeEach(async ({ page }) => {
  // Open takes a file chooser and Save As downloads, as without the File System Access API
  await fallbackFileApis(page)
})

/** the hidden-data fixtures carry a title, an author and a company (hidden-fixtures.ts) */
const fixture = (ext: string) =>
  join(repoRoot, 'packages/ooxml-repair/tests/fixtures', `hidden-data.${ext}`)
const activeTab = (page: Page) => page.locator('.tab[aria-selected="true"]')

/** File › Document properties…: the dialog, once its Info fields show */
async function properties(page: Page, kind: IslandKind) {
  const frame = await editor(page, kind)
  // the File menu, once the editor has finished opening (a notice strip arriving while it
  // opens can close the menu again)
  const dialog = frame.locator('[data-document-properties]')
  await expect(async () => {
    // a slow click can open the dialog and still time out; its backdrop then covers the menu
    if (await dialog.isVisible()) return
    await frame.locator('.gladoffice-file-menu-trigger').click({ timeout: 5000 })
    await frame.getByRole('menuitem', { name: /^Document properties…/ }).click({ timeout: 5000 })
  }).toPass({ timeout: 60_000 })
  await expect(dialog.locator('[data-section="info"] [data-field="title"]')).toBeVisible({
    timeout: 30_000,
  })
  return dialog
}
const field = (dialog: Awaited<ReturnType<typeof properties>>, id: string) =>
  dialog.locator(`[data-section="info"] [data-field="${id}"]`)

async function editSaveReopen(page: Page, kind: IslandKind, ext: string) {
  await page.goto('/')
  await openFile(page, fixture(ext))
  let dialog = await properties(page, kind)
  // Info is the first section and holds the file's values
  await expect(dialog.locator('[data-section]').first()).toHaveAttribute('data-section', 'info')
  await expect(field(dialog, 'title')).toHaveValue('Secret plan')
  await expect(field(dialog, 'company')).toHaveValue('Acme Corp')
  await field(dialog, 'title').fill('Open plan')
  await field(dialog, 'company').fill('Beta Ltd')
  await field(dialog, 'description').fill('Second draft')
  await dialog.locator('[data-document-properties-ok]').click()
  await expect(dialog).toBeHidden()
  await expect(activeTab(page)).toHaveClass(/is-dirty/)

  const { path } = await saveDownload(page, test.info(), `info.${ext}`)
  await openFile(page, path)
  await expect(activeTab(page)).toContainText(`info.${ext}`)
  dialog = await properties(page, kind)
  await expect(field(dialog, 'title')).toHaveValue('Open plan')
  await expect(field(dialog, 'company')).toHaveValue('Beta Ltd')
  await expect(field(dialog, 'description')).toHaveValue('Second draft')
  await expect(dialog.locator('[data-section="info"] [data-author-name]')).toHaveValue('Jane Doe')
  // Cancel stores nothing: the reopened tab stays saved
  await dialog.locator('[data-document-properties-cancel]').click()
  await expect(dialog).toBeHidden()
  await expect(activeTab(page)).not.toHaveClass(/is-dirty/)
}

test('Docs keeps edited Info through save and reopen', async ({ page }) => {
  test.slow()
  await editSaveReopen(page, 'docs', 'docx')
})

test('Sheets keeps edited Info through save and reopen', async ({ page }) => {
  test.slow()
  await editSaveReopen(page, 'sheets', 'xlsx')
})

test('Slides keeps edited Info through save and reopen', async ({ page }) => {
  test.slow()
  await editSaveReopen(page, 'slides', 'pptx')
})

test("Inspect document's Edit opens Document properties", async ({ page }) => {
  test.slow()
  await page.goto('/')
  await openFile(page, fixture('docx'))
  // Inspect document… stays disabled while the document still opens
  const frame = await editor(page, 'docs')
  const inspect = page.locator('#hidden-data-dialog')
  await chooseFileCommand(frame, 'file.inspect-document', inspect)
  await expect(inspect).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 })
  await inspect.locator('[data-command="dialog.hidden-data.edit-properties"]').click()
  await expect(inspect).toBeHidden()
  const dialog = frame.locator('[data-document-properties]')
  await expect(field(dialog, 'title')).toHaveValue('Secret plan', { timeout: 30_000 })
  await expect(dialog.locator('[data-section]').first()).toHaveAttribute('data-section', 'info')
})
