// SPDX-License-Identifier: Apache-2.0
// Background music (docs/spec/editors.md, Background music): a library piece, trimmed,
// applied to the page as one undo step, stored as MP3. GLADOFFICE_SHOTS=<folder> also
// saves the dialog in the light and the dark theme at 1280 × 720 and 1366 × 650.
import { expect, test, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { fallbackFileApis } from './helpers'

const shots = process.env.GLADOFFICE_SHOTS

async function newWebsite(page: Page) {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('link', { name: 'New Website', exact: true }).click()
  await expect(page.locator('iframe[data-editor-kind="design"]').last()).toBeVisible()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 30_000,
  })
  return page.frameLocator('iframe[data-editor-kind="design"]').last()
}

test('a library piece is trimmed and applied as background music, and undo removes it', async ({
  page,
}) => {
  test.setTimeout(180_000)
  const frame = await newWebsite(page)
  const media = frame.locator('.artboard-viewport [data-el-type="media"]')
  await expect(media).toHaveCount(0)
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-background-music]').first().click()
  const dialog = frame.locator('[data-music-dialog]')
  await expect(dialog).toBeVisible()
  const pieces = dialog.locator('[data-music-piece]')
  await expect(pieces.first()).toBeVisible({ timeout: 30_000 })
  await pieces.first().locator('[data-music-choose]').click()
  await expect(dialog.locator('[data-music-options]')).toBeVisible()
  await dialog.locator('[data-music-start]').fill('1')
  await dialog.locator('[data-music-start]').press('Tab')
  await dialog.locator('[data-music-end]').fill('5')
  await dialog.locator('[data-music-end]').press('Tab')
  await dialog.locator('[data-music-fade-out]').fill('1')
  await dialog.locator('[data-music-fade-out]').press('Tab')
  await expect(dialog.locator('[data-music-end]')).toHaveValue('5')
  // the actions stay in view whatever the window's height
  await expect(frame.locator('[data-music-apply]')).toBeInViewport()
  await frame.locator('[data-music-apply]').click()
  await expect(dialog).toHaveCount(0, { timeout: 120_000 })
  await expect(media).toHaveCount(1)
  await expect(media.locator('[data-media="audio"]')).toHaveCount(1)

  // the clip is the 4 seconds asked for: play it and read its length
  await frame.getByRole('button', { name: 'Play', exact: true }).first().click()
  const audio = media.locator('audio')
  await expect(audio).toHaveCount(1)
  const seconds = await audio.evaluate(
    (el: HTMLAudioElement) =>
      new Promise<number>((done) => {
        if (el.readyState >= 1) return done(el.duration)
        el.addEventListener('loadedmetadata', () => done(el.duration), { once: true })
      }),
  )
  expect(seconds).toBeGreaterThan(3.9)
  expect(seconds).toBeLessThan(4.1)
  expect(await audio.evaluate((el: HTMLAudioElement) => el.loop)).toBe(true)
  expect(await audio.getAttribute('src')).toMatch(/^data:audio\/mpeg;base64,/)
  await frame.locator('[data-command="toolbar.media.Stop"]').click()
  // stopped: the player is gone and the clip shows its Play button again
  await expect(audio).toHaveCount(0)
  await expect(media.locator('[data-media-play]')).toBeVisible()
  await expect(frame.locator('[data-command="toolbar.media.Play"]')).toBeVisible()

  await frame
    .locator('.artboard-viewport')
    .first()
    .click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('ControlOrMeta+z')
  await expect(media).toHaveCount(0)
})

test('a whole library piece is stored as MP3 of a few megabytes', async ({ page, browserName }) => {
  // Playwright's Firefox runs WebAssembly at the baseline tier only: a 4-minute piece takes
  // about ten minutes to encode there, one in a plain Firefox (docs/testing/e2e.md)
  test.skip(browserName === 'firefox', 'WebAssembly runs unoptimized under Playwright')
  test.setTimeout(240_000)
  const frame = await newWebsite(page)
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-background-music]').first().click()
  const dialog = frame.locator('[data-music-dialog]')
  const pieces = dialog.locator('[data-music-piece]')
  await expect(pieces.first()).toBeVisible({ timeout: 30_000 })
  // the first piece of 3 to 5 minutes
  const lengths = await pieces.locator('[data-music-choose] span:last-child').allTextContents()
  const index = lengths.findIndex((text) => /^[34]:\d\d$/.test(text.trim()))
  expect(index).toBeGreaterThanOrEqual(0)
  const [m, s] = lengths[index]!.trim().split(':').map(Number)
  const seconds = m! * 60 + s!
  await pieces.nth(index).locator('[data-music-choose]').click()
  await frame.locator('[data-music-apply]').click()
  await expect(dialog).toHaveCount(0, { timeout: 180_000 })
  await frame.getByRole('button', { name: 'Play', exact: true }).first().click()
  const src = (await frame
    .locator('.artboard-viewport [data-el-type="media"] audio')
    .getAttribute('src'))!
  expect(src).toMatch(/^data:audio\/mpeg;base64,/)
  const bytes = ((src.length - src.indexOf(',') - 1) * 3) / 4
  // 192 kbit/s and the reverb's tail: about 24 KB a second, far below WAV's 176 KB
  expect(bytes).toBeLessThan(seconds * 30_000)
  expect(bytes).toBeLessThan(8_000_000)
  await frame.getByRole('button', { name: 'Stop', exact: true }).first().click()
})

for (const [width, height] of [
  [1280, 720],
  [1366, 650],
] as const)
  for (const theme of ['light', 'dark'] as const)
    test(`the background music dialog at ${width} x ${height}, ${theme}`, async ({ page }) => {
      test.skip(!shots, 'screenshots only')
      await page.setViewportSize({ width, height })
      await page.addInitScript((t) => localStorage.setItem('gladoffice-theme', t), theme)
      const frame = await newWebsite(page)
      await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
      await frame.locator('[data-background-music]').first().click()
      const dialog = frame.locator('[data-music-dialog]')
      await expect(dialog.locator('[data-music-piece]').first()).toBeVisible({ timeout: 30_000 })
      await dialog.locator('[data-music-choose]').first().click()
      await expect(dialog.locator('[data-music-options]')).toBeVisible()
      await expect(frame.locator('[data-music-apply]')).toBeInViewport({ ratio: 1 })
      await expect(frame.getByRole('heading', { name: 'Add background music' })).toBeInViewport({
        ratio: 1,
      })
      await page.screenshot({ path: resolve(shots!, `dialog-${width}x${height}-${theme}.png`) })
    })
