// SPDX-License-Identifier: Apache-2.0
// The speech files' first-use download (docs/spec/tts.md, 6): the dialog gives the size,
// shows progress, Cancel stops it and keeps nothing, a failure offers Retry. Skipped when
// the build has no speech files.
import { expect, test, type Page } from '@playwright/test'
import { fallbackFileApis } from './helpers'

test.setTimeout(300_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

async function openSpeechDialog(page: Page) {
  await page.goto('/')
  await page.getByRole('link', { name: 'New Audio', exact: true }).click()
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="audio"]')
  await expect(root.locator('.gladoffice-file-menu-trigger')).toBeVisible()
  await root.locator('[data-command="menu.edit"]').click()
  await root.locator('[data-command="insert.speech"]').click()
  const dialog = page.locator('[data-speech-dialog="insert"]')
  await expect(dialog.locator('[data-speech-generate], [data-speech-missing]')).toBeVisible()
  return dialog
}

test('the speech download can be cancelled and retried', async ({ page }) => {
  const dialog = await openSpeechDialog(page)
  test.skip(
    await dialog.locator('[data-speech-missing]').isVisible(),
    'this build ships no speech files (packages/tts/files/ not fetched)',
  )
  // a fresh browser has nothing stored: the size is given before anything downloads
  await expect(dialog.locator('[data-speech-download]')).toContainText(/MB/)
  await dialog.locator('[data-speech-text]').fill('Hello.')

  // Cancel during the download: the dialog stays as it was, still asking to download
  await dialog.locator('[data-speech-generate]').click()
  await expect(dialog.locator('[data-speech-step="downloading"]')).toBeVisible()
  await dialog.locator('[data-speech-cancel]').click()
  await expect(dialog.locator('[data-speech-step="idle"]')).toBeAttached()
  await expect(dialog.locator('[data-speech-download]')).toBeVisible()

  // a failed download says so; Retry tries again and finishes
  // offline: the speech worker's requests (through the service worker) fail too, which a
  // page route would not catch
  await page.context().setOffline(true)
  await dialog.locator('[data-speech-generate]').click()
  await expect(dialog.locator('[data-speech-failure="download"]')).toBeVisible({ timeout: 60_000 })
  await page.context().setOffline(false)
  await dialog.locator('[data-speech-retry]').click()
  await expect(dialog.locator('[data-speech-progress]')).toBeVisible()
  await expect(dialog).toHaveCount(0, { timeout: 240_000 })
})
