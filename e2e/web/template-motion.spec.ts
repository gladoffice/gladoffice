// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, Video cards and Home strip: a video card shows its poster and plays
// its clip on hover. The test serves a tiny poster and clip for every motion preview; a build
// without the motion pack asks for none (its cards draw their live render), and the hover
// tests skip there.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', 'motion', name))
const POSTER = fixture('poster.webp')
const CLIP = fixture('clip.mp4')

// once the service worker controls the page it answers the previews itself, past the route below
test.use({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' })

test.beforeEach(async ({ page }) => {
  await page.route(/\/motion\/[^/]+\.(?:webp|mp4)$/, (route) => {
    const clip = route.request().url().endsWith('.mp4')
    return route.fulfill({
      status: 200,
      contentType: clip ? 'video/mp4' : 'image/webp',
      headers: { 'Cross-Origin-Resource-Policy': 'cross-origin' },
      body: clip ? CLIP : POSTER,
    })
  })
})

/** the first card of the gallery's Mobile Video category, its poster shown */
async function videoCard(page: Page): Promise<Locator> {
  await page.goto('/#/templates?category=mobile-video')
  const card = page.locator('#template-gallery').getByTestId('template-card').first()
  const poster = card.locator('img[data-card-poster]')
  await expect(poster.or(card.locator('.live'))).toBeVisible()
  test.skip(!(await poster.count()), 'a build without the motion pack draws live renders')
  return card
}

const playing = (card: Locator) =>
  card
    .locator('video[data-card-clip]')
    .evaluate((video: HTMLVideoElement) => !video.paused && video.currentTime > 0)

test('hovering a video card plays its clip over the poster', async ({ page }) => {
  const card = await videoCard(page)
  // nothing is asked for before the hover
  await expect(card.locator('video')).toHaveCount(0)
  await card.hover()
  await expect.poll(() => playing(card)).toBe(true)
  await expect(card.locator('video[data-card-clip]')).toHaveCSS('opacity', '1')
  // the poster stays under it
  await expect(card.locator('img[data-card-poster]')).toBeAttached()
})

test('leaving a video card stops the clip and shows the poster', async ({ page }) => {
  const card = await videoCard(page)
  await card.hover()
  await expect.poll(() => playing(card)).toBe(true)
  await page.mouse.move(2, 2)
  await expect(card.locator('video')).toHaveCount(0)
  await expect(card.locator('img[data-card-poster]')).toBeVisible()
})

test('reduced motion keeps video cards on their poster', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const card = await videoCard(page)
  await card.hover()
  await page.waitForTimeout(600)
  await expect(card.locator('video')).toHaveCount(0)
  await expect(card.locator('img[data-card-poster]')).toBeVisible()
})

test("Home's Video chip opens the video templates", async ({ page }) => {
  await page.goto('/')
  const chips = page.locator('.templates-section a.chip')
  // Home draws its strip after first paint: read the chips once they are there
  await expect(chips.filter({ hasText: 'Mobile App' })).toBeVisible()
  const names = await chips.allTextContents()
  const at = names.map((name) => name.trim()).indexOf('Mobile App')
  const video = chips.nth(at + 1)
  await expect(video).toHaveText('Video')
  await expect(video).toHaveAttribute('href', '#/templates?category=videos')
  await video.click()
  await expect(page).toHaveURL(/#\/templates\?category=videos$/)
  await expect(page.locator('#template-gallery').getByTestId('template-card').first()).toBeVisible()
  // the strip's fixed video example follows the mobile app card
  await page.goto('/')
  await expect(
    page.locator('.templates-section [data-testid="template-card"][title$=" — Mobile Video"]'),
  ).toBeVisible()
  const titles = await page
    .locator('.templates-section [data-testid="template-card"]')
    .evaluateAll((cards) => cards.map((card) => card.getAttribute('title')?.split(' — ').at(-1)))
  expect(titles[titles.indexOf('Mobile App') + 1]).toBe('Mobile Video')
})
