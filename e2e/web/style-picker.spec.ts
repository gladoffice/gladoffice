// SPDX-License-Identifier: Apache-2.0
// The Style panel, the style picker and the gallery's style bar (docs/spec/editors.md,
// Style panel and picker). Until stylepick's picker entry is on next they exist only in a
// build made with GLADOFFICE_STYLEPICK_STUB=1 (a stand-in picker over the real catalogue,
// the real engine); run with GLADOFFICE_TEST_STYLEPICK_STUB=1 against such a build.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { fallbackFileApis, useTemplate } from './helpers'

test.skip(
  !process.env.GLADOFFICE_TEST_STYLEPICK_STUB,
  'Needs a build made with GLADOFFICE_STYLEPICK_STUB=1',
)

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
  await expect(panel.getByRole('button', { name: 'Save as my style' })).toBeEnabled()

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
