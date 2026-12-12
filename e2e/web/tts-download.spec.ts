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
  await page.locator('.create-card.audio').click()
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="audio"]')
  await expect(root.locator('.gladoffice-file-menu-trigger')).toBeVisible()
  await root.locator('[data-command="menu.edit"]').click()
  await root.locator('[data-command="insert.speech"]').click()
  const dialog = page.locator('[data-speech-dialog="insert"]')
  await expect(dialog.locator('[data-speech-generate], [data-speech-missing]')).toBeVisible()
  return dialog
}

async function openForDownload(page: Page) {
  const dialog = await openSpeechDialog(page)
  test.skip(
    await dialog.locator('[data-speech-missing]').isVisible(),
    'this build ships no speech files (packages/tts/files/ not fetched)',
  )
  // a fresh browser has nothing stored: the size is given before anything downloads
  await expect(dialog.locator('[data-speech-download]')).toContainText(/MB/)
  await dialog.locator('[data-speech-text]').fill('Hello.')
  return dialog
}

test('Cancel during the speech download keeps the dialog as it was', async ({ page }) => {
  const dialog = await openForDownload(page)
  await dialog.locator('[data-speech-generate]').click()
  await expect(dialog.locator('[data-speech-step="downloading"]')).toBeVisible()
  await dialog.locator('[data-speech-cancel]').click()
  await expect(dialog.locator('[data-speech-step="idle"]')).toBeAttached()
  await expect(dialog.locator('[data-speech-download]')).toBeVisible()
})

test.describe('a failed download', () => {
  // Offline must reach the speech worker's requests, which go through the service worker.
  // Playwright's Firefox applies setOffline to the page's browsing context only, so the
  // service worker's own fetches still reach the network there and the download succeeds
  // (checked 2026-12-12, Playwright 1.62; Chromium and WebKit honour it). Firefox runs this
  // one without the service worker, so the worker's requests go out themselves and fail; the
  // Cancel test keeps the service worker in every browser.
  test.use({
    serviceWorkers: async ({ browserName }, use) =>
      use(browserName === 'firefox' ? 'block' : 'allow'),
  })

  test('says so, and Retry downloads and finishes', async ({ page }) => {
    const dialog = await openForDownload(page)
    await page.context().setOffline(true)
    await dialog.locator('[data-speech-generate]').click()
    await expect(dialog.locator('[data-speech-failure="download"]')).toBeVisible({
      timeout: 60_000,
    })
    await page.context().setOffline(false)
    await dialog.locator('[data-speech-retry]').click()
    await expect(dialog.locator('[data-speech-progress]')).toBeVisible()
    await expect(dialog).toHaveCount(0, { timeout: 240_000 })
  })
})
