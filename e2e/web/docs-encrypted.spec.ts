// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-encrypted-files.md: a password-encrypted Word file opens after
// its password and an edited save reopens with the same password.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { closeActive, dropFile, editor, fallbackFileApis, repoRoot, saveDownload } from './helpers'

test.slow()

const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
// the fixtures' password, set before the product became GladOffice
const PASSWORD = 'GladOffice pässwörd 1'
const fixture = readFileSync(
  resolve(repoRoot, 'packages/docs-core/tests/fixtures/encrypted/agile.docx'),
)

/** The password dialog shows over the editor area before the editor mounts. */
async function unlock(page: Page, password: string) {
  const frame = page.frameLocator('iframe[data-editor-kind="docs"]').last()
  const dialog = frame.locator('.pwd-dialog')
  await expect(dialog).toBeVisible()
  await dialog.locator('input').fill(password)
  await dialog.locator('.gladoffice-dialog-primary').click()
  return { frame, dialog }
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('an encrypted docx opens after its password and saves encrypted', async ({ page }, info) => {
  await dropFile(page, 'Secret.docx', fixture, mime)
  const wrong = await unlock(page, 'not the password')
  await expect(wrong.dialog.locator('.fld-error')).toBeVisible()
  await unlock(page, PASSWORD)
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(content).toContainText('Agile secret text.')

  const untouched = await saveDownload(page, info, 'secret-untouched.docx')
  expect(untouched.bytes).toEqual(new Uint8Array(fixture))

  await content.locator('p').first().click()
  await page.keyboard.press('Home')
  await page.keyboard.type('Edited in the browser. ')
  await expect(content).toContainText('Edited in the browser.')
  const saved = await saveDownload(page, info, 'secret-edited.docx')
  // still a compound file, not a plain ZIP
  expect([...saved.bytes.subarray(0, 4)]).toEqual([0xd0, 0xcf, 0x11, 0xe0])

  await closeActive(page)
  await dropFile(page, 'Secret reopened.docx', saved.bytes, mime)
  await unlock(page, PASSWORD)
  await expect(
    (await editor(page, 'docs')).locator('.editor-scroll .tiptap').first(),
  ).toContainText('Edited in the browser.')
})
