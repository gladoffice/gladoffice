// SPDX-License-Identifier: Apache-2.0
// Video in the shell (docs/spec/video.md, 2): its Home card, tab tile, colour and new link.
// The card's id is `movie`: `video` is the Video viewer's kind.
import { expect, test, type Page } from '@playwright/test'
import { editor, featureVideo, featureVideoOff, keepColorScheme } from './helpers'

test.skip(!featureVideo, featureVideoOff)

const videoTab = (page: Page) => page.locator('.tab[aria-selected="true"]')

/** a new video document: a design tab on a 16:9 canvas with Video's tile and name */
async function expectNewVideo(page: Page): Promise<void> {
  const frame = await editor(page, 'design')
  await expect(frame.locator('.gladoffice-artboard[data-kind="video"]').first()).toBeAttached()
  await expect(frame.getByText('1920 × 1080 px')).toBeVisible()
  await expect(videoTab(page).locator('.tab-title')).toHaveText('Untitled video')
  await expect(videoTab(page).locator('.file-tile')).toHaveClass(/\bmovie\b/)
  await expect(videoTab(page)).toHaveAttribute('title', /— Video$/)
}

test('Home has a Video card that opens a 16:9 video document', async ({ page }) => {
  await page.goto('/')
  const card = page.locator('.create-card[data-kind="movie"]')
  await expect(card).toHaveAttribute('href', '#/new/video')
  await expect(card.locator('.card-title')).toHaveText('Video')
  await expect(page.locator('.create-surface:has(> .create-card.movie)')).toContainText(
    'Animated and motion-graphics videos, with a timeline and sound',
  )
  await expect(card).toHaveCSS('cursor', 'pointer')
  // after Website & App
  const ids = await page
    .locator('.create-card')
    .evaluateAll((cards) => cards.map((c) => (c as HTMLElement).dataset.kind))
  expect(ids[ids.indexOf('web') + 1]).toBe('movie')
  await expect(page.locator('.card-formats.movie[data-formats="opens"]')).toContainText('.glad')
  await expect(page.locator('.card-formats.movie[data-formats="savesAndExports"]')).toHaveAttribute(
    'aria-label',
    /^\.mp4 \.webm \.gif .* \.glad /,
  )
  await page.locator('.create-card.movie').click()
  await expectNewVideo(page)
})

for (const scheme of ['light', 'dark'] as const)
  test(`a video tab takes the video tile and colour (${scheme})`, async ({ page }) => {
    // it loads Home first (Firefox drops a scheme emulated on about:blank); a second load
    // races the first in Firefox
    await keepColorScheme(page, scheme)
    await page.locator('.create-card[data-kind="movie"]').click()
    const frame = await editor(page, 'design')
    const tile = videoTab(page).locator('.file-tile')
    await expect(tile).toHaveClass(/\bmovie\b/)
    await expect(tile).toHaveCSS('color', 'rgb(255, 255, 255)')
    await expect(tile.locator('.file-tile-bg')).toHaveCSS('fill', 'rgb(79, 82, 229)')
    // the File button takes Video's accent (shell.md, Kind colours)
    const trigger = frame.locator('.gladoffice-file-menu-trigger')
    await expect(trigger).toHaveCSS(
      'background-color',
      scheme === 'light' ? 'rgb(67, 71, 217)' : 'rgb(159, 165, 255)',
    )
  })

test('/new/video opens a new video', async ({ page }) => {
  await page.goto('/new/video')
  await expectNewVideo(page)
  await expect(page.locator('.tab')).toHaveCount(1)
  // the address gives way to the new tab's own route
  await expect(page).toHaveURL(/\/#\/[0-9a-f]{8}-[0-9a-f-]{27}$/)
})
