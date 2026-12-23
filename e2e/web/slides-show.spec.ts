// SPDX-License-Identifier: Apache-2.0
// Slide show tools in Slides (docs/spec/editors.md, Slide show tools).
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.slides').click()
})

test('the pen draws in the show and B blanks the screen', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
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

test('a slide number and Enter jump; the show menu and its end', async ({ page }) => {
  const frame = await editor(page, 'slides')
  for (let i = 0; i < 2; i++) await frame.locator('[data-add-slide]').click()
  await frame.locator('[data-slide-rail] [data-page-thumb]').first().click()
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  const counter = frame.locator('[role="toolbar"]').getByText(/\d+ \/ 3/)
  await expect(counter).toHaveText('1 / 3')
  await page.keyboard.type('3')
  await page.keyboard.press('Enter')
  await expect(counter).toHaveText('3 / 3')

  // right-click: the show's own menu; Last Viewed goes back to slide 1
  await frame.locator('.artboard-tr').click({ button: 'right' })
  await frame.locator('[data-show-menu]').getByRole('menuitem', { name: 'Last Viewed' }).click()
  await expect(counter).toHaveText('1 / 3')
  await frame.locator('.artboard-tr').click({ button: 'right' })
  await frame.locator('[data-show-menu]').getByRole('menuitem', { name: 'See All Slides' }).click()
  await frame.locator('[data-show-grid] button').nth(2).click()
  await expect(counter).toHaveText('3 / 3')

  // past the last slide: PowerPoint's black end screen, then the show ends
  await page.keyboard.press('ArrowRight')
  await expect(frame.locator('[data-show-ended]')).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(frame.locator('[data-show-ink]')).toHaveCount(0)
})

test('a timed slide advances on its own', async ({ page }) => {
  const frame = await editor(page, 'slides')
  await frame.locator('[data-add-slide]').click()
  await frame.locator('[data-slide-rail] [data-page-thumb]').first().click()
  await page.keyboard.press('Escape')
  await frame.getByRole('button', { name: 'Animate', exact: true }).first().click()
  await frame.locator('[data-advance-after] input').fill('0.5')
  await frame.locator('[data-advance-after] input').press('Enter')
  // every count the show has had, kept in the page: slide 1 is up for only half a second, which
  // a check from outside can miss
  type Counts = Window & { counts?: string[] }
  await frame.locator('body').evaluate((body) => {
    const counts: string[] = ((window as Counts).counts = [])
    new MutationObserver(() => {
      const count = body.querySelector('.present-mode .page-count')?.textContent?.trim()
      if (count && count !== counts.at(-1)) counts.push(count)
    }).observe(body, { childList: true, characterData: true, subtree: true })
  })
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  await expect
    .poll(() => frame.locator('body').evaluate(() => (window as Counts).counts))
    .toEqual(['1 / 2', '2 / 2'])
})

test('a custom show plays its slides in its order', async ({ page }) => {
  const frame = await editor(page, 'slides')
  for (let i = 0; i < 2; i++) await frame.locator('[data-add-slide]').click()
  await frame.locator('button[data-show-menu-button]').click()
  await frame.locator('[data-custom-shows-open]').click()
  await frame.locator('[data-show-new]').click()
  await frame.locator('[data-show-name]').fill('Short')
  const source = frame.locator('[data-show-source] input[type="checkbox"]')
  await source.nth(2).check()
  await frame.locator('[data-show-add]').click()
  await source.nth(0).check()
  await frame.locator('[data-show-add]').click()
  await expect(frame.locator('[data-show-slides] button')).toHaveCount(2)
  await frame.locator('[data-show-ok]').click()
  await frame.locator('[data-show-play]').click()
  const counter = frame.locator('[role="toolbar"]').getByText(/\d+ \/ 3/)
  await expect(counter).toHaveText('3 / 3')
  await page.keyboard.press('ArrowRight')
  await expect(counter).toHaveText('1 / 3')
  // the show ends after its last slide
  await page.keyboard.press('ArrowRight')
  await expect(frame.locator('[data-show-ended]')).toBeVisible()
  await page.keyboard.press('Escape')
})

test('a slide zoom jumps and returns in the show', async ({ page }) => {
  const frame = await editor(page, 'slides')
  for (let i = 0; i < 2; i++) await frame.locator('[data-add-slide]').click()
  await frame.locator('[data-slide-rail] [data-page-thumb]').first().click()
  await page.keyboard.press('Escape')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.getByRole('button', { name: 'Slide Zoom', exact: true }).click()
  await frame.locator('[data-zoom-pick]').nth(2).click()
  await frame.locator('[data-zoom-insert]').click()
  const zoom = frame.locator('[data-artboard-page]:not([data-page-thumb] *) [data-zoom="slide"]')
  await expect(zoom).toHaveCount(1)
  await frame.locator('[data-zoom-return-toggle]').click()
  await expect(frame.locator('[data-zoom-return-toggle]')).toHaveAttribute('aria-pressed', 'true')

  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  const counter = frame.locator('[role="toolbar"]').getByText(/\d+ \/ 3/)
  await expect(counter).toHaveText('1 / 3')
  await frame.locator('.artboard-tr [data-zoom="slide"]').click()
  await expect(counter).toHaveText('3 / 3')
  // Return to Zoom: after its slide, back to the zoom's
  await page.keyboard.press('ArrowRight')
  await expect(counter).toHaveText('1 / 3')
  await page.keyboard.press('Escape')
})
