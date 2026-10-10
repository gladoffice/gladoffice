// SPDX-License-Identifier: Apache-2.0
// Slide Master view in the new Slides (docs/spec/editors.md, Slide Master view).
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

const canvas = '[data-oab-page]:not([data-page-thumb] *)'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'New Slides', exact: true }).click()
})

test('slide master view edits a layout and the slides follow', async ({ page }) => {
  const frame = await editor(page, 'slides')
  const thumbs = frame.locator('[data-slide-rail] [data-page-thumb]')
  await frame.locator('[data-add-slide]').click()
  await expect(thumbs).toHaveCount(2)
  await thumbs.nth(1).click()
  const title = () => frame.locator(`${canvas} [data-el-type="text"]`).first().boundingBox()
  const before = (await title())!

  await frame.locator('[data-slide-master-toggle]').click()
  await expect(frame.locator('[data-master-view]')).toBeVisible()
  await frame.locator('[data-slide-rail] [data-page-thumb][title="Title and Content"]').click()
  await expect(frame.locator('[data-master-view]')).toContainText('Title and Content')
  await frame.locator(`${canvas} [data-el-type="text"]`, { hasText: 'Click to add title' }).click()
  for (let i = 0; i < 6; i++) await page.keyboard.press('Shift+ArrowDown')
  await frame.locator('[data-close-master-view]').click()
  await expect(frame.locator('[data-master-view]')).toHaveCount(0)

  // back on the slides: the title of the Title and Content slide moved down
  await expect(thumbs).toHaveCount(2)
  await thumbs.nth(1).click()
  await expect.poll(async () => (await title())!.y).toBeGreaterThan(before.y + 10)
  // one undo puts it back
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(async () => Math.round((await title())!.y)).toBe(Math.round(before.y))
})
