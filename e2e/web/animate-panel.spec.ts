// SPDX-License-Identifier: Apache-2.0
// The Animate panel's picker, previews and parameters (docs/spec/editors.md, Animate panel).
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis, insertSlideShape } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('search, preview, apply, change a parameter and undo', async ({ page }) => {
  await page.getByRole('link', { name: 'New presentation', exact: true }).click()
  const frame = await editor(page, 'slides')
  await page.keyboard.press('Escape')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await insertSlideShape(frame, 'rect')
  await frame.getByRole('button', { name: 'Animate', exact: true }).first().click()
  const panel = frame.locator('[data-animate-selection]')

  // search narrows the grouped list
  await panel.locator('[data-motion-search]').fill('rise')
  const rise = panel.locator('[data-pick-effect="rise"]')
  await expect(rise).toBeVisible()
  await expect(panel.locator('[data-pick-effect="fade"]')).toHaveCount(0)

  // pointing at an entry plays it on the sample with the engine
  await rise.hover()
  await expect(panel.locator('[data-motion-description]')).toContainText('Fades in while rising')
  const sample = panel.locator('[data-motion-preview] [data-el-id="motion-sample"]')
  await expect(sample).toBeVisible()
  await expect
    .poll(() => sample.evaluate((n) => n.getAnimations({ subtree: true }).length))
    .toBeGreaterThan(0)

  // picking applies it
  await rise.click()
  const effects = panel.locator('[data-effects] li')
  await expect(effects).toHaveCount(1)
  await expect(effects.first()).toContainText('Entrance: Rise')

  // a parameter, then one undo puts it back
  const distance = panel.locator('[data-param="distance"]')
  await distance.locator('input[type="range"]').fill('60')
  await expect(distance).toContainText('60 px')
  await panel.locator('[data-motion-description]').click()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(distance).toContainText('24 px')
  await expect(effects.first()).toContainText('Entrance: Rise')
})

test("Draw on's Direction, Start and End set the step's params", async ({ page }) => {
  await page.getByRole('link', { name: 'New presentation', exact: true }).click()
  const frame = await editor(page, 'slides')
  await page.keyboard.press('Escape')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await insertSlideShape(frame, 'rect')
  await frame.getByRole('button', { name: 'Animate', exact: true }).first().click()
  const panel = frame.locator('[data-animate-selection]')
  await panel.locator('[data-motion-search]').fill('draw on')
  await panel.locator('[data-pick-effect="draw-on"]').click()
  await expect(panel.locator('[data-effects] li')).toHaveCount(1)
  const params = panel.locator('[data-motion-params="draw-on"]')
  // the defaults: from the start, over the whole stroke
  const direction = params.locator('[data-param="direction"]')
  await expect(direction.getByRole('button', { name: 'From start' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(params.locator('[data-param="from"]')).toContainText('0 %')
  await expect(params.locator('[data-param="to"]')).toContainText('100 %')
  await direction.getByRole('button', { name: 'From end' }).click()
  await expect(direction.getByRole('button', { name: 'From end' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await params.locator('[data-param="from"] input[type="range"]').fill('0.2')
  await expect(params.locator('[data-param="from"]')).toContainText('20 %')
  // one undo puts Start back, the next the direction
  await panel.locator('[data-motion-description]').click()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(params.locator('[data-param="from"]')).toContainText('0 %')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(direction.getByRole('button', { name: 'From start' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})

test('the transitions picker previews and applies a transition', async ({ page }) => {
  await page.getByRole('link', { name: 'New presentation', exact: true }).click()
  const frame = await editor(page, 'slides')
  await page.keyboard.press('Escape')
  await frame.getByRole('button', { name: 'Animate', exact: true }).first().click()
  const curl = frame.locator('[data-transition="page-curl"]')
  const thumb = curl.locator('[data-transition-thumb] > div').last()
  // standing at 45 % until pointed at, then playing
  await expect(thumb).toHaveCSS('animation-play-state', 'paused')
  await curl.hover()
  await expect(thumb).toHaveCSS('animation-play-state', 'running')
  await curl.click()
  await expect(curl).toHaveAttribute('aria-pressed', 'true')
  await expect(frame.locator('[data-transition="none"]')).toHaveAttribute('aria-pressed', 'false')
})

test('the Animate tab and Auto-animate show the running figure', async ({ page }) => {
  await page.getByRole('link', { name: 'New presentation', exact: true }).click()
  const frame = await editor(page, 'slides')
  await page.keyboard.press('Escape')
  const tab = frame.getByRole('button', { name: 'Animate', exact: true }).first()
  // the speed lines of the running figure; Sparkles means AI only
  const runner = 'svg path[d="M2 7h5"]'
  await expect(tab.locator(runner)).toHaveCount(1)
  await tab.click()
  const auto = frame.getByRole('button', { name: 'Auto-animate this page', exact: true })
  await expect(auto.locator(runner)).toHaveCount(1)
})
