// SPDX-License-Identifier: Apache-2.0
// The Style panel, the style picker and the gallery's style bar (docs/spec/editors.md,
// Style panel and picker), on stylepick's real engine and picker data.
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

test('the Style panel changes, fine-tunes and undoes a style', async ({ page }) => {
  const strip = page.locator('.templates-section')
  await expect(strip).toBeVisible({ timeout: 15_000 })
  await useTemplate(strip.getByTestId('template-card').first())
  const frame = await designReady(page)
  const panel = await stylePanel(frame)
  await expect(panel.locator('[data-current-style]')).toHaveAttribute('data-current-style', '')
  await panel.getByRole('button', { name: 'Choose a style' }).click()

  const picker = frame.locator('[data-style-picker]')
  await expect(picker.locator('[data-style-card]').first()).toBeVisible({ timeout: 20_000 })
  // every card shows the user's page in its style
  await expect(picker.locator('[data-style-preview="ready"]').first()).toBeVisible({
    timeout: 20_000,
  })
  // only the rows in view are in the page
  await picker.getByRole('tab', { name: 'All styles' }).click()
  const total = Number(await picker.locator('[data-style-grid]').getAttribute('data-total'))
  expect(total).toBeGreaterThan(1000)
  expect(await picker.locator('[data-style-card]').count()).toBeLessThan(80)
  // search, then choose
  await picker.getByRole('searchbox', { name: 'Search styles' }).fill('woodcut')
  const card = picker.locator('[data-style-card="woodcut"]')
  await expect(card).toBeVisible({ timeout: 15_000 })
  await card.getByRole('button').first().click()
  await expect(picker).toHaveCount(0)
  await expect(panel.locator('[data-current-style]')).toHaveAttribute(
    'data-current-style',
    'woodcut',
  )

  // fine-tune the font pairing: another option, marked as tuned
  const fonts = panel.locator('[data-style-item="fonts"]')
  await fonts.getByRole('button').first().click()
  const option = fonts.locator('[data-style-option]').nth(1)
  const id = await option.getAttribute('data-style-option')
  await expect(fonts.locator('[data-style-preview="ready"]').first()).toBeVisible({
    timeout: 20_000,
  })
  await option.click()
  await expect(fonts.locator(`[data-style-option="${id}"]`)).toHaveAttribute('aria-pressed', 'true')
  await expect(fonts.locator('[data-tuned]')).toBeVisible()
  await expect(panel.locator('[data-favourite-style]')).toBeEnabled()

  // one undo returns the font pairing; another the document as designed
  await frame.locator('.artboard-root').press('Control+z')
  await expect(fonts.locator('[data-tuned]')).toHaveCount(0)
  await frame.locator('.artboard-root').press('Control+z')
  await expect(panel.locator('[data-current-style]')).toHaveAttribute('data-current-style', '')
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

/** a design from the strip's first template, in the Style panel, styled with woodcut */
async function styledFromTemplate(page: Page) {
  const strip = page.locator('.templates-section')
  await expect(strip).toBeVisible({ timeout: 15_000 })
  await useTemplate(strip.getByTestId('template-card').first())
  const frame = await designReady(page)
  const panel = await stylePanel(frame)
  await panel.locator('[data-change-style]').click()
  const picker = frame.locator('[data-style-picker]')
  await picker.getByRole('searchbox', { name: 'Search styles' }).fill('woodcut')
  const card = picker.locator('[data-style-card="woodcut"]')
  await expect(card).toBeVisible({ timeout: 20_000 })
  await card.getByRole('button').first().click()
  await expect(picker).toHaveCount(0)
  await expect(panel.locator('[data-current-style]')).toHaveAttribute(
    'data-current-style',
    'woodcut',
  )
  return { frame, panel, picker }
}

test('as designed returns a styled document to its template', async ({ page }) => {
  const { frame, panel, picker } = await styledFromTemplate(page)
  const root = frame.locator('.artboard-root')
  await panel.locator('[data-change-style]').click()
  const designed = picker.locator('[data-as-designed]')
  await expect(designed).toHaveAttribute('aria-pressed', 'false')
  await expect(designed).not.toHaveAttribute('aria-disabled', 'true')
  await designed.click()
  await expect(picker).toHaveCount(0)
  await expect(panel.locator('[data-current-style]')).toHaveAttribute('data-current-style', '')
  // one undo brings the style back
  await root.press('Control+z')
  await expect(panel.locator('[data-current-style]')).toHaveAttribute(
    'data-current-style',
    'woodcut',
  )

  // a blank design does not know a template: the choice says why it cannot be used
  await page.goto('/')
  await page.getByRole('button', { name: 'New Design', exact: true }).click()
  const blank = await designReady(page)
  const blankPanel = await stylePanel(blank)
  await blankPanel.getByRole('button', { name: 'Choose a style' }).click()
  const blankPicker = blank.locator('[data-style-picker]')
  await blankPicker.getByRole('searchbox', { name: 'Search styles' }).fill('woodcut')
  await blankPicker.locator('[data-style-card="woodcut"]').getByRole('button').first().click()
  await expect(blankPicker).toHaveCount(0)
  await blankPanel.locator('[data-change-style]').click()
  const blankDesigned = blankPicker.locator('[data-as-designed]')
  await expect(blankDesigned).toHaveAttribute('aria-disabled', 'true')
  await expect(blankDesigned).toHaveAttribute('title', /not made from a template/)
})

test("the magnifier shows a style's pictures full size", async ({ page }) => {
  const { frame, panel, picker } = await styledFromTemplate(page)
  await panel.locator('[data-change-style]').click()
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
  const box = frame.locator('[data-style-lightbox]')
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
  // on the scrim beside the dialog, inside the editor's frame
  const dialog = (await box.boundingBox())!
  await page.mouse.click(dialog.x - 8, dialog.y + dialog.height / 2)
  await expect(box).toHaveCount(0)
  await expect(picker).toBeVisible()
  await card.hover()
  await zoom.click()
  await box.getByRole('button', { name: 'Choose this style' }).click()
  await expect(picker).toHaveCount(0)
  await expect(panel.locator('[data-current-style]')).toHaveAttribute(
    'data-current-style',
    'ukiyo-e',
  )
  // the Style panel's pictures have it too
  await panel.locator('[data-current-style]').hover()
  await panel.locator('[data-current-style] [data-zoom]').first().click()
  await expect(box).toBeVisible()
  await expect(box.getByRole('button', { name: 'Choose this style' })).toHaveCount(0)
  await box.getByRole('button', { name: 'Close' }).click()
  await expect(box).toHaveCount(0)
})

test('a tuned style added to favourites is listed with its badge', async ({ page }) => {
  const { panel, picker } = await styledFromTemplate(page)
  const fonts = panel.locator('[data-style-item="fonts"]')
  await fonts.getByRole('button').first().click()
  await fonts.locator('[data-style-option]').nth(1).click()
  await expect(fonts.locator('[data-tuned]')).toBeVisible()
  const favourite = panel.locator('[data-favourite-style]')
  await expect(favourite).toHaveText(/Add to favorites/)
  await favourite.click()
  await expect(favourite).toHaveText(/Remove from favorites/)
  await panel.locator('[data-change-style]').click()
  await expect(picker.getByRole('tab', { name: 'My styles' })).toHaveCount(0)
  await picker.getByRole('tab', { name: 'Favorites' }).click()
  const card = picker.locator('[data-style-card="woodcut"]')
  await expect(card).toHaveCount(1)
  await expect(card.locator('[data-tuned-badge]')).toBeVisible()
  // the tuned favourite is the current style
  await expect(card).toHaveClass(/border-brand-500/)
})
