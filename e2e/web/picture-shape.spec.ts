// SPDX-License-Identifier: Apache-2.0
// Pictures cut to a shape (docs/spec/editors.md, Pictures cut to a shape).
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { closeActive, editor, fallbackFileApis, openFile, repoRoot, saveDownload } from './helpers'

const blank = resolve(repoRoot, 'fixtures/blank/blank.pptx')
const canvas = '[data-artboard-page]:not([data-page-thumb] *)'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('crop to shape clips the picture and keeps the shape through a pptx round trip', async ({
  page,
}, testInfo) => {
  await openFile(page, blank)
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Uploads', exact: true }).first().click()
  const uploads = frame.locator('[aria-label="Uploads"]')
  await uploads
    .locator('[data-uploads-input]')
    .setInputFiles(resolve(repoRoot, 'apps/web/public/icon-192.png'))
  await uploads.locator('[role="button"][draggable="true"]').first().click()
  const clip = frame.locator(`${canvas} [data-el-type="image"] [data-image-clip]`)
  await expect(clip).toHaveCount(1)
  const clipPath = () => clip.evaluate((el) => getComputedStyle(el).clipPath)
  expect(await clipPath()).toBe('none')

  // the menu from the toolbar: a blob
  const trigger = frame.locator('[data-crop-to-shape]')
  const menu = frame.locator('[data-crop-to-shape-menu]')
  await trigger.click()
  await menu.locator('[data-shape="blob-1"]').click()
  await expect(menu).toHaveCount(0)
  await expect.poll(clipPath).toMatch(/^path\(/)
  const blob = await clipPath()
  // the border goes along the shape, never as a rectangle
  expect(await clip.evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe('0px')

  // one undoable edit
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(clipPath).toBe('none')

  // from the keyboard: the trigger, then a shape, then None goes back to a rectangle
  await trigger.focus()
  await page.keyboard.press('Enter')
  await menu.locator('[data-shape="heart"]').focus()
  await page.keyboard.press('Enter')
  await expect.poll(clipPath).toMatch(/^path\(/)
  const heart = await clipPath()
  expect(heart).not.toBe(blob)
  await trigger.click()
  await menu.locator('[data-shape="none"]').click()
  await expect.poll(clipPath).toBe('none')
  await trigger.click()
  await menu.locator('[data-shape="heart"]').click()
  await expect.poll(clipPath).toBe(heart)

  // through PowerPoint and back: still cut to the heart
  const saved = await saveDownload(page, testInfo, 'picture-shape.pptx')
  await closeActive(page)
  await openFile(page, saved.path)
  const reopened = await editor(page, 'slides')
  const back = reopened.locator(`${canvas} [data-el-type="image"] [data-image-clip]`)
  await expect(back).toHaveCount(1)
  await expect.poll(() => back.evaluate((el) => getComputedStyle(el).clipPath)).toMatch(/^path\(/)
  await reopened.locator(`${canvas} [data-el-type="image"]`).click()
  await reopened.locator('[data-crop-to-shape]').click()
  await expect(reopened.locator('[data-crop-to-shape-menu] [data-shape="heart"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})
