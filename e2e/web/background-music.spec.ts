// SPDX-License-Identifier: Apache-2.0
// Background music (docs/spec/editors.md, Background music): a library piece, trimmed,
// applied to the page as one undo step. GLADOFFICE_SHOTS=<folder> also saves the dialog
// in the light and the dark theme.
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
  if (shots) await page.screenshot({ path: resolve(shots, 'dialog-light.png') })

  await dialog.locator('[data-music-apply]').click()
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
  await frame.getByRole('button', { name: 'Stop', exact: true }).first().click()

  await frame.locator('.artboard-viewport').first().click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('ControlOrMeta+z')
  await expect(media).toHaveCount(0)
})

test('the background music dialog in the dark theme', async ({ page }) => {
  test.skip(!shots, 'screenshots only')
  await page.addInitScript(() => localStorage.setItem('gladoffice-theme', 'dark'))
  const frame = await newWebsite(page)
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-background-music]').first().click()
  const dialog = frame.locator('[data-music-dialog]')
  await expect(dialog.locator('[data-music-piece]').first()).toBeVisible({ timeout: 30_000 })
  await dialog.locator('[data-music-choose]').first().click()
  await expect(dialog.locator('[data-music-options]')).toBeVisible()
  await page.screenshot({ path: resolve(shots!, 'dialog-dark.png') })
})
