// SPDX-License-Identifier: Apache-2.0
// Long actions can be cancelled and show their progress (docs/spec/shell.md, Long actions
// give immediate, visible progress; docs/spec/music.md, Interchange).
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis, fileMenuItem, openFile } from './helpers'

const sample = 'fixtures/music/morning-light.gladmusic'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('music MP3 export shows a percentage and Cancel stops it without a download', async ({
  page,
}) => {
  test.skip(test.info().project.name !== 'chromium', 'CPU throttling is a Chromium CDP call')
  test.setTimeout(240_000)
  const downloads: string[] = []
  page.on('download', (download) => downloads.push(download.suggestedFilename()))
  await openFile(page, sample)
  const music = await editor(page, 'music')
  await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })
  const cdp = await page.context().newCDPSession(page)
  // slowed down, the export is still waiting for the song's render when it starts
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })
  try {
    await fileMenuItem(page, /^MP3/)
    const status = music.locator('.music-status [role="status"] .music-message')
    await expect(status).toHaveText(/^Exporting MP3… \d+\s?%$/, { timeout: 30_000 })
    await music.locator('.music-status').getByRole('button', { name: 'Cancel' }).click()
    await expect(status).toHaveCount(0)
    await expect(
      music.locator('.music-status').getByRole('button', { name: 'Cancel' }),
    ).toHaveCount(0)
  } finally {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }).catch(() => {})
    await cdp.detach().catch(() => {})
  }
  // the render goes on for playback; nothing is written and no error shows
  await expect(music.locator('.music-render-state')).toHaveText('Ready', { timeout: 120_000 })
  await page.waitForTimeout(1000)
  expect(downloads).toEqual([])
  await expect(music.locator('.music-message')).toHaveCount(0)
  await expect(page.locator('[role="alertdialog"]')).toHaveCount(0)
})
