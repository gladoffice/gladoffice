// SPDX-License-Identifier: Apache-2.0
// Inspect and remove hidden data (docs/spec/office-hidden-data.md, Editors): File › Inspect
// document… in Docs, Sheets and Slides lists what the next save would carry; Remove reopens
// the tab on the cleaned file, unsaved. Chromium.
import { expect, test, type Page } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decryptDocx } from '../../packages/docs-core/src/docx-crypto'
import {
  chooseFileCommand,
  editor,
  fallbackFileApis,
  openFile,
  repoRoot,
  type IslandKind,
} from './helpers'

test.beforeEach(async ({ page }) => {
  // Open takes a file chooser, as without the File System Access API
  await fallbackFileApis(page)
})

const fixture = (ext: string) =>
  join(repoRoot, 'packages/ooxml-repair/tests/fixtures', `hidden-data.${ext}`)
const dialog = (page: Page) => page.locator('#hidden-data-dialog')
const activeTab = (page: Page) => page.locator('.tab[aria-selected="true"]')

/** File › Inspect document…; the categories the dialog lists, once it has read the file */
async function inspect(page: Page, kind: IslandKind): Promise<string[]> {
  // Docs shows its File menu while the body still opens, with the row disabled until then
  await chooseFileCommand(await editor(page, kind), 'file.inspect-document', dialog(page))
  await expect(dialog(page)).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 })
  return dialog(page)
    .locator('.hidden-data-row')
    .evaluateAll((rows) => rows.map((row) => (row as HTMLElement).dataset.category!))
}

/**
 * Opens the fixture, checks the categories it must still hold after the editor's own save,
 * ticks `extra` besides the defaults, removes them, and inspects the reopened tab again.
 */
async function inspectAndRemove(
  page: Page,
  kind: IslandKind,
  ext: string,
  extra: string,
  file = fixture(ext),
) {
  // the editor opens twice (docs/testing/e2e.md, Timing in tests)
  test.slow()
  await page.goto('/')
  await openFile(page, file)
  const found = await inspect(page, kind)
  expect(found).toContain('properties')
  expect(found).toContain(extra)
  const row = (category: string) =>
    dialog(page).locator(`.hidden-data-row[data-category="${category}"] input`)
  // the defaults are ticked, the others are not
  await expect(row('properties')).toBeChecked()
  await expect(row(extra)).not.toBeChecked()
  await row(extra).check()
  await dialog(page).locator('[data-command="dialog.hidden-data.remove"]').click()
  await expect(dialog(page)).toBeHidden()
  // the tab reopens on the cleaned file, unsaved, with the notice that undo starts again
  await expect(page.getByText(/Hidden data removed/)).toBeVisible({ timeout: 60_000 })
  await expect(activeTab(page)).toHaveClass(/is-dirty/)
  await expect(activeTab(page)).toContainText(`hidden-data.${ext}`)
  const left = await inspect(page, kind)
  expect(left).not.toContain('properties')
  expect(left).not.toContain(extra)
  // what was not ticked stays
  for (const category of found.filter(
    (category) =>
      category !== extra && !['properties', 'personal-info', 'picture-metadata'].includes(category),
  ))
    expect(left).toContain(category)
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toBeHidden()
}

test('Docs inspects and removes hidden data', async ({ page }) => {
  await inspectAndRemove(page, 'docs', 'docx', 'comments')
})

test('Sheets inspects and removes hidden data', async ({ page }) => {
  await inspectAndRemove(page, 'sheets', 'xlsx', 'comments')
})

test("Sheets inspects a workbook under Excel's own password, and again after Remove", async ({
  page,
}, testInfo) => {
  const own = readFileSync(join(repoRoot, 'e2e/fixtures/protected/excel-own.xlsx'))
  const { encrypt } = await decryptDocx(new Uint8Array(own), 'VelvetSweatshop')
  const file = testInfo.outputPath('hidden-data.xlsx')
  writeFileSync(file, await encrypt(new Uint8Array(readFileSync(fixture('xlsx')))))
  await inspectAndRemove(page, 'sheets', 'xlsx', 'comments', file)
})

test('Slides inspects and removes hidden data', async ({ page }) => {
  await inspectAndRemove(page, 'slides', 'pptx', 'notes')
})
