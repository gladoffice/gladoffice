// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import french from '../../packages/artboard/src/i18n/locales/fr'

test.use({ locale: 'fr-FR', colorScheme: 'light', serviceWorkers: 'block' })

test('a delayed template dictionary leaves Home usable and never flashes English', async ({
  page,
  request,
}) => {
  const manifest = await (await request.get('/.vite/manifest.json')).json()
  const dictionary = manifest['../../packages/artboard/src/i18n/locales/fr.ts'].file as string
  let release!: () => void
  const ready = new Promise<void>((resolve) => (release = resolve))
  const requested = page.waitForRequest(`**/${dictionary}`)
  await page.route(`**/${dictionary}`, async (route) => {
    await ready
    await route.continue()
  })
  await page.addInitScript(() => {
    const seen = window as unknown as { englishStripLabel: boolean }
    seen.englishStripLabel = false
    const watch = () => {
      for (const button of document.querySelectorAll(
        '.templates-section button, .templates-section a',
      )) {
        const label = button.getAttribute('aria-label') ?? button.textContent?.trim() ?? ''
        if (/^(Presentation|Website|Mobile app|Scroll forward|Scroll back|See all\b)/.test(label))
          seen.englishStripLabel = true
      }
    }
    new MutationObserver(watch).observe(document, {
      childList: true,
      characterData: true,
      attributes: true,
      subtree: true,
    })
  })
  try {
    // Firefox may count the held dictionary towards the load event, which then never comes.
    await page.goto('/', { waitUntil: 'commit' })
    await requested
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr-FR')
    await expect(page.locator('#home-panel h1')).toBeVisible()
    const placeholder = page.locator('#home-panel .templates-placeholder')
    await expect(placeholder).toBeVisible()
    await expect(placeholder).toBeEmpty()
    await expect(page.locator('.templates-section')).toHaveCount(0)
    // The shell responds while the strip's language download is still held.
    await page.locator('#theme-button').click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  } finally {
    release()
  }
  const strip = page.locator('.templates-section')
  await expect(strip.getByRole('link', { name: french.Presentation, exact: true })).toBeVisible()
  await expect(strip.locator('[data-strip-row]')).toBeVisible()
  expect(
    await page.evaluate(
      () => (window as unknown as { englishStripLabel: boolean }).englishStripLabel,
    ),
  ).toBe(false)
})
