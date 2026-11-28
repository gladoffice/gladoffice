// SPDX-License-Identifier: Apache-2.0
// The full web app's offline download fails and Try again finishes it (docs/spec/shell.md,
// Install › Full and light). Chromium: its install prompt.
import { expect, test } from '@playwright/test'
import { mockPlan, offerPrompt, openFromDownload, plan } from './install-helpers'

test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium install prompt')
test.use({ serviceWorkers: 'block' })

test('a failed full download says so and Try again downloads every feature', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#panels')).toBeVisible()
  const failing = plan.files[1]!.path
  const { requested, release } = await mockPlan(page, { failOnce: failing })
  release()
  const dialog = await openFromDownload(page)
  await offerPrompt(page)
  await dialog.locator('#install-full').click()
  const failed = dialog.locator('#install-failed')
  await expect(failed).toContainText('could not')
  await expect(dialog.locator('#install-done')).toHaveCount(0)
  await failed.getByRole('button', { name: 'Try again' }).click()
  await expect(dialog.locator('#install-done')).toHaveText('✓ Everything here works offline.')
  await expect(failed).toHaveCount(0)
  // the failed file was asked for again
  expect(requested.filter((path) => path === failing)).toHaveLength(2)
  expect(await page.evaluate(() => localStorage.getItem('gladoffice.shell.offlineMode'))).toBe(
    'full',
  )
})
