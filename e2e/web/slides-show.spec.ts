// SPDX-License-Identifier: Apache-2.0
// Slide show tools in the new Slides (docs/spec/editors.md, Slide show tools).
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'New Slides', exact: true }).click()
})

test('the pen draws in the show and B blanks the screen', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Present', exact: true }).click()
  const ink = frame.locator('[data-show-ink]')
  await expect(ink).toBeVisible()

  await page.keyboard.press('ControlOrMeta+p')
  const box = (await ink.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.4, { steps: 5 })
  await page.mouse.up()
  await expect(frame.locator('[data-ink-stroke]')).toHaveCount(1)
  // the pen does not turn the page
  await expect(frame.locator('[role="toolbar"]').getByText('1 / 1')).toBeAttached()

  await page.keyboard.press('b')
  await expect(frame.locator('[data-show-screen="black"]')).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(frame.locator('[data-show-screen]')).toHaveCount(0)
  // E erases the slide's ink; Esc puts the pen down, then ends the show
  await page.keyboard.press('e')
  await expect(frame.locator('[data-ink-stroke]')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(ink).toHaveCount(0)
})
