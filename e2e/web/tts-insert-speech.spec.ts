// SPDX-License-Identifier: Apache-2.0
// Insert speech… (docs/spec/tts.md, 8): the speech dialog speaks the text offline and the
// speech goes in at the cursor as one undo step. Skipped when the build has no speech files.
import { expect, test, type Page } from '@playwright/test'
import { fallbackFileApis } from './helpers'

test.setTimeout(300_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

async function audioEditor(page: Page) {
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="audio"]')
  await expect(root).toBeVisible()
  await expect(root.locator('.gladoffice-file-menu-trigger')).toBeVisible()
  return root
}

test('insert speech adds speech at the cursor', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'New Audio', exact: true }).click()
  const root = await audioEditor(page)
  const length = root.getByRole('toolbar', { name: 'Playback' })
  await expect(length).toContainText('Length 0:00.000')
  await root.locator('[data-command="menu.insert"]').click()
  await root.locator('[data-command="insert.speech"]').click()
  const dialog = page.locator('[data-speech-dialog="insert"]')
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('[data-speech-generate], [data-speech-missing]')).toBeVisible()
  test.skip(
    await dialog.locator('[data-speech-missing]').isVisible(),
    'this build ships no speech files (packages/tts/files/ not fetched)',
  )
  await dialog.locator('[data-speech-text]').fill('Hello from GladOffice. 你好。')
  await dialog.locator('[data-speech-generate]').click()
  // the step shows at once, then the dialog closes with the speech
  await expect(dialog.locator('[data-speech-progress]')).toBeVisible()
  await expect(dialog).toHaveCount(0, { timeout: 240_000 })
  await expect(length).not.toContainText('Length 0:00.000')
  await expect(root.locator('.au-track')).toHaveCount(1)
  const undo = root.getByRole('button', { name: 'Undo', exact: true })
  await undo.click()
  await expect(length).toContainText('Length 0:00.000')
  await expect(undo).toBeDisabled()
})
