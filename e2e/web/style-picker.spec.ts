// SPDX-License-Identifier: Apache-2.0
// The style picker and the gallery's style bar (docs/spec/editors.md, Style picker), on
// stylepick's real engine and picker data. The editors' Design panel: design-panel.spec.ts.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { fallbackFileApis, useTemplate } from './helpers'

async function designReady(page: Page): Promise<FrameLocator> {
  await expect(page.locator('iframe[data-editor-kind="design"]').last()).toBeVisible()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 30_000,
  })
  return page.frameLocator('iframe[data-editor-kind="design"]').last()
}

/** the Style panel, open */
async function stylePanel(frame: FrameLocator) {
  const panel = frame.locator('[data-style-panel]')
  await expect(async () => {
    if (!(await panel.isVisible()))
      await frame.getByRole('button', { name: 'Style', exact: true }).first().click()
    await expect(panel).toBeVisible({ timeout: 2000 })
  }).toPass()
  return panel
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('the gallery shows templates in a style and starts documents in it', async ({ page }) => {
  await page
    .locator('.templates-section')
    .getByRole('button', { name: 'Poster', exact: true })
    .click()
  const gallery = page.getByRole('dialog', { name: 'All templates' })
  const bar = gallery.locator('[data-style-bar]')
  await expect(bar).toBeVisible({ timeout: 15_000 })
  await expect(bar.locator('[data-style-choice]')).toHaveText(/As designed/)
  await bar.locator('[data-style-choice]').click()
  const picker = gallery.locator('[data-style-picker]')
  const first = picker.locator('[data-style-card]').first()
  await expect(first).toBeVisible({ timeout: 20_000 })
  const id = (await first.getAttribute('data-style-card'))!
  await first.getByRole('button').first().click()
  await expect(picker).toHaveCount(0)
  await expect(bar.locator('[data-style-choice]')).not.toHaveText(/As designed/)
  // the cards in view are drawn in the style
  await expect(gallery.locator('[data-style-preview="ready"]').first()).toBeVisible({
    timeout: 20_000,
  })

  // a template chosen now opens in the style
  await useTemplate(gallery.getByTestId('template-card').first())
  let frame = await designReady(page)
  let panel = await stylePanel(frame)
  await expect(panel.locator('[data-current-style]')).toHaveAttribute('data-current-style', id)

  // and so does a blank design
  await page.goto('/')
  await page
    .locator('.templates-section')
    .getByRole('button', { name: 'Poster', exact: true })
    .click()
  await gallery.locator('[data-style-choice]').click()
  await picker.locator(`[data-style-card="${id}"]`).first().getByRole('button').first().click()
  await gallery.locator('[data-style-blank]').click()
  frame = await designReady(page)
  panel = await stylePanel(frame)
  await expect(panel.locator('[data-current-style]')).toHaveAttribute('data-current-style', id)
})

/** the gallery's style picker, open */
async function galleryPicker(page: Page) {
  await page
    .locator('.templates-section')
    .getByRole('button', { name: 'Poster', exact: true })
    .click()
  const gallery = page.getByRole('dialog', { name: 'All templates' })
  await gallery.locator('[data-style-bar] [data-style-choice]').click()
  const picker = gallery.locator('[data-style-picker]')
  await expect(picker.locator('[data-style-card]').first()).toBeVisible({ timeout: 20_000 })
  return { gallery, picker }
}

test("the magnifier shows a style's pictures full size", async ({ page }) => {
  const { gallery, picker } = await galleryPicker(page)
  // a sub-category lists its styles
  await picker.getByRole('button', { name: 'Expand' }).first().click()
  await picker.locator('[data-style-categories] .ml-6 button').first().click()
  await expect(picker.locator('[data-style-count]')).not.toHaveText(/^0 /)
  await expect(picker.locator('[data-style-card]').first()).toBeVisible({ timeout: 20_000 })
  await picker.locator('[data-style-categories] button[aria-pressed]').first().click()
  await picker.getByRole('searchbox', { name: 'Search styles' }).fill('ukiyo')
  const card = picker.locator('[data-style-card="ukiyo-e"]')
  await expect(card).toBeVisible({ timeout: 15_000 })
  await card.hover()
  const zoom = card.locator('[data-zoom="scene"]')
  await expect(zoom).toBeVisible()
  await zoom.click()
  const box = gallery.locator('[data-style-lightbox]')
  await expect(box).toBeVisible()
  const name = await card.getByRole('button').first().getAttribute('aria-label')
  await expect(box.getByRole('heading')).toHaveText(name!)
  const img = box.locator('img')
  await expect(img).toHaveAttribute('src', /ukiyo-e--scene/)
  await expect(img).not.toHaveAttribute('src', /thumb/)
  // the whole picture, 3:2, never cropped
  await expect(img).toHaveCSS('object-fit', 'contain')
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1200)
  const size = await img.boundingBox()
  expect(Math.abs(size!.width / size!.height - 1.5)).toBeLessThan(0.02)
  await box.getByRole('button', { name: 'Next picture' }).click()
  await expect(img).not.toHaveAttribute('src', /ukiyo-e--scene/)
  await page.keyboard.press('ArrowLeft')
  await expect(img).toHaveAttribute('src', /ukiyo-e--scene/)
  // Escape closes the lightbox only
  await page.keyboard.press('Escape')
  await expect(box).toHaveCount(0)
  await expect(picker).toBeVisible()
  // a click outside closes it too, and Choose this style picks the style
  await zoom.focus()
  await page.keyboard.press('Enter')
  await expect(box).toBeVisible()
  // on the scrim beside the dialog
  const dialog = (await box.boundingBox())!
  await page.mouse.click(dialog.x - 8, dialog.y + dialog.height / 2)
  await expect(box).toHaveCount(0)
  await expect(picker).toBeVisible()
  await card.hover()
  await zoom.click()
  await box.getByRole('button', { name: 'Choose this style' }).click()
  await expect(picker).toHaveCount(0)
  await expect(gallery.locator('[data-style-choice]')).not.toHaveText(/As designed/)
})
