// SPDX-License-Identifier: Apache-2.0
// Sounds on slides (docs/spec/sound-effects.md): the Animate panel's Sound menu and its
// preview, and the show's Mute toggle. Audio itself is counted, not heard: the page's
// AudioBufferSourceNode.start is wrapped before the editor loads.
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.addInitScript(() => {
    const w = window as unknown as { __soundStarts: number }
    w.__soundStarts = 0
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
      ;(window.top as unknown as { __soundStarts: number }).__soundStarts += 1
      return start.apply(this, args)
    }
  })
  await page.goto('/')
})

test('the sound menu previews a sound and the show has a mute toggle', async ({ page }) => {
  await page.locator('.create-card.slides').click()
  const frame = await editor(page, 'slides')
  await page.keyboard.press('Escape')
  await frame.getByRole('button', { name: 'Animate', exact: true }).first().click()
  const starts = () =>
    page.evaluate(() => (window as unknown as { __soundStarts: number }).__soundStarts)

  // the page transition's Sound row: None, then all 101 sounds, the 79 SFX1 ones included
  // ("every consumer of the list (the library, the Animate panel's menu, …) has them",
  // docs/spec/sound-effects.md, SFX1); picking plays nothing
  const menu = frame.locator('[data-sound-picker] [data-sound]').first()
  await menu.click()
  const rows = frame.locator('[data-sound-picker] [role="option"]')
  await expect(rows).toHaveCount(1 + 101)
  await frame.locator('[data-sound-picker] [role="option"][data-value="coin"]').click()
  const preview = frame.locator('[data-sound-picker] [data-sound-preview]').first()
  await expect(preview).toBeEnabled()
  await expect(preview).toHaveCSS('cursor', 'pointer')
  expect(await starts()).toBe(0)
  // ▶ renders the sound with the synthesizer and plays it once
  await preview.click()
  await expect.poll(starts).toBe(1)

  // the show: Mute is in its toolbar and keeps its state while the show runs
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  const mute = frame.locator('[data-show-mute]')
  await expect(mute).toHaveAttribute('aria-pressed', 'false')
  await mute.click()
  await expect(mute).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
})
