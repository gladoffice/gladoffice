// SPDX-License-Identifier: Apache-2.0
// The tab's playback control (docs/spec/shell.md, Playback control on the tab): a playing
// tab's speaker pauses and resumes its music from another tab, and its popover seeks.
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis, openFile } from './helpers'

const canon = 'packages/music-library/library/pieces/classical-pachelbel-canon.gladmusic'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test("a playing tab's speaker pauses and resumes the music without switching tabs", async ({
  page,
}) => {
  await openFile(page, canon)
  const music = await editor(page, 'music')
  await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })
  await music.locator('.music-play').click()
  await expect(music.getByRole('button', { name: 'Pause', exact: true })).toBeVisible({
    timeout: 30_000,
  })
  const canonTab = page.locator('.tab-strip [role="tab"]', { hasText: 'classical-pachelbel-canon' })
  const speaker = page.locator('.tab-playback')
  await expect(speaker).toHaveAttribute('data-playback', 'playing')
  await expect(speaker).toHaveAccessibleName(/^Pause playback in classical-pachelbel-canon/)
  // the progress line moves along the tab's bottom edge
  const progress = canonTab.locator('.tab-progress')
  await expect(progress).toBeAttached()

  // another tab comes to the front; the music plays on in its own
  await openFile(page, 'fixtures/music/morning-light.gladmusic')
  const other = page.locator('.tab-strip [role="tab"]', { hasText: 'morning-light' })
  await expect(other).toHaveAttribute('aria-selected', 'true')

  await speaker.click()
  await expect(speaker).toHaveAttribute('data-playback', 'paused')
  await expect(speaker).toHaveAccessibleName(/^Resume playback in /)
  await expect(other).toHaveAttribute('aria-selected', 'true')
  await expect(canonTab).toHaveAttribute('aria-selected', 'false')

  // the popover: the time and a seek while paused
  await speaker.hover()
  const panel = page.locator('.tab-playback-panel')
  await expect(panel).toBeVisible()
  await expect(panel.locator('.tab-playback-time')).toHaveText(/^\d+:\d\d\s\/\s4:\d\d$/)
  await panel.getByRole('slider', { name: 'Position' }).fill('60')
  await expect(panel.getByRole('slider', { name: 'Position' })).toHaveAttribute(
    'aria-valuetext',
    /^1:00 of 4:\d\d$/,
  )
  await page.keyboard.press('Escape')

  await speaker.click()
  await expect(speaker).toHaveAttribute('data-playback', 'playing')
  await expect(other).toHaveAttribute('aria-selected', 'true')
  await page.mouse.move(0, 0)
  await speaker.hover()
  await expect(panel).toBeVisible()
  await panel.getByRole('button', { name: 'Stop', exact: true }).click()
  await expect(speaker).toHaveCount(0)
})
