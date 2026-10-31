// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, Home › Templates › Card shapes
import { expect, test, type Locator, type Page } from '@playwright/test'

const frameRatio = (card: Locator) =>
  card.locator('[data-card-frame]').evaluate((frame) => {
    const box = frame.getBoundingClientRect()
    return box.width / box.height
  })

/** the first card of a category in Home's strip (one card per category) */
const homeCard = (page: Page, category: string) =>
  page.locator(`.templates-section [data-testid="template-card"][title$="— ${category}" i]`).first()

async function galleryCard(page: Page, category: string) {
  await page.goto(`/#/templates?category=${category}`)
  const card = page.locator('#template-gallery').getByTestId('template-card').first()
  await expect(card.locator('[data-card-frame] [data-artboard-page]')).toBeVisible()
  return card
}

/** the hover scroll's vertical offset, in px */
const scrollOffset = (card: Locator) =>
  card.locator('.card-scroll').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m42)

test.use({ viewport: { width: 1440, height: 900 } })

test('mobile app cards are 9:16 on Home and in the gallery', async ({ page }) => {
  await page.goto('/')
  const home = homeCard(page, 'Mobile app')
  await expect(home.locator('[data-artboard-page]')).toBeVisible()
  expect(await frameRatio(home)).toBeCloseTo(9 / 16, 2)
  const grid = await galleryCard(page, 'mobile-app')
  expect(await frameRatio(grid)).toBeCloseTo(9 / 16, 2)
  // the render fills the width and shows the top of the screen
  const fit = await grid.evaluate((card) => {
    const box = card.querySelector<HTMLElement>('[data-card-frame]')!
    const frame = box.getBoundingClientRect()
    const render = card.querySelector('.card-scroll')!.getBoundingClientRect()
    return {
      // inside the frame's border
      width: render.width - box.clientWidth,
      top: render.top - frame.top - box.clientTop,
      tall: render.height > box.clientHeight,
    }
  })
  expect(Math.abs(fit.width)).toBeLessThanOrEqual(1)
  expect(Math.abs(fit.top)).toBeLessThanOrEqual(1)
  expect(fit.tall).toBe(true)
})

test('website cards stay 16:10 and scroll through the page on hover', async ({ page }) => {
  await page.goto('/')
  const home = homeCard(page, 'Website')
  await expect(home.locator('[data-artboard-page]')).toBeVisible()
  expect(await frameRatio(home)).toBeCloseTo(1.6, 2)
  const grid = await galleryCard(page, 'website')
  expect(await frameRatio(grid)).toBeCloseTo(1.6, 2)
  const frameHeight = await grid
    .locator('[data-card-frame]')
    .evaluate((f) => f.getBoundingClientRect().height)
  await grid.hover()
  // the whole first page is drawn, taller than the card
  await expect
    .poll(() => grid.locator('.card-scroll').evaluate((el) => el.getBoundingClientRect().height))
    .toBeGreaterThan(frameHeight * 1.5)
  await page.waitForTimeout(800)
  const mid = await scrollOffset(grid)
  expect(mid).toBeLessThan(-5)
  await page.screenshot({ path: test.info().outputPath('website-card-mid-scroll.png') })
  // at the end the bottom of the page meets the bottom of the card
  await expect
    .poll(
      () =>
        grid.evaluate((card) => {
          const frame = card.querySelector('[data-card-frame]')!.getBoundingClientRect()
          const render = card.querySelector('.card-scroll')!.getBoundingClientRect()
          return Math.abs(render.bottom - frame.bottom)
        }),
      { timeout: 10_000 },
    )
    .toBeLessThanOrEqual(2)
  await page.mouse.move(5, 5)
  await expect.poll(() => scrollOffset(grid)).toBe(0)
})

test('reduced motion keeps website cards still', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const grid = await galleryCard(page, 'website')
  await grid.hover()
  await page.waitForTimeout(700)
  expect(await scrollOffset(grid)).toBe(0)
})
