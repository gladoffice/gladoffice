// SPDX-License-Identifier: Apache-2.0
// Music's score exports and File › Import show their progress and can be cancelled
// (docs/spec/shell.md, Long actions give immediate, visible progress; docs/spec/music.md,
// Interchange and Editor wiring). The CPU is slowed so each action runs long enough to be
// cancelled; the tests check the order of events, never the time they take.
import { expect, test, type Page } from '@playwright/test'
import { editor, fallbackFileApis, fileMenuItem, openFile } from './helpers'

const sample = 'fixtures/music/morning-light.gladmusic'

test.beforeEach(async ({ page }) => {
  test.skip(test.info().project.name !== 'chromium', 'CPU throttling is a Chromium CDP call')
  await fallbackFileApis(page)
  await page.goto('/')
})

async function throttled(page: Page, rate: number, run: () => Promise<void>): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate })
  try {
    await run()
  } finally {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }).catch(() => {})
    await cdp.detach().catch(() => {})
  }
}

test('a music score export shows a percentage and Cancel stops it without a download', async ({
  page,
}) => {
  test.setTimeout(240_000)
  const downloads: string[] = []
  page.on('download', (download) => downloads.push(download.suggestedFilename()))
  await openFile(page, sample)
  // the example song (Canon in D, six staves): a score of many systems
  await fileMenuItem(page, /^Open the example song/)
  await expect(page.locator('.tab[aria-selected="true"]')).toHaveAttribute('title', /^Canon in D/, {
    timeout: 60_000,
  })
  const music = await editor(page, 'music')
  await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })
  const status = music.locator('.music-status [role="status"] .music-message')
  const cancel = music.locator('.music-status').getByRole('button', { name: 'Cancel' })
  await throttled(page, 6, async () => {
    await fileMenuItem(page, /^PDF score/, /^Export$/)
    await expect(status).toHaveText(/^Exporting PDF… \d+\s?%$/, { timeout: 60_000 })
    await cancel.click()
    await expect(status).toHaveCount(0)
    await expect(cancel).toHaveCount(0)
  })
  // nothing is written and no error shows
  await page.waitForTimeout(2000)
  expect(downloads).toEqual([])
  await expect(music.locator('.music-message')).toHaveCount(0)
  await expect(page.locator('[role="alertdialog"]')).toHaveCount(0)
})

test('a music import shows its step and Cancel leaves the score unchanged', async ({ page }) => {
  test.setTimeout(240_000)
  await openFile(page, sample)
  const music = await editor(page, 'music')
  await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })
  const tabs = page.locator('.tab')
  const tabCount = await tabs.count()
  const title = await page.locator('.tab[aria-selected="true"]').getAttribute('title')
  const undo = music.getByRole('button', { name: 'Undo' })
  const undoEnabled = await undo.isEnabled()
  const systems = await music.locator('.music-system').count()
  // a long tune (4,000 bars, under the importer's per-voice limit): a conversion that takes a while
  const abc =
    'X:1\nT:Long tune\nM:4/4\nL:1/4\nK:C\n' +
    Array.from({ length: 4000 }, (_, i) => (i % 4 === 3 ? 'C D E F |\n' : 'G A B c | ')).join('')
  const status = music.locator('.music-status [role="status"] .music-message')
  const cancel = music.locator('.music-status').getByRole('button', { name: 'Cancel' })
  await throttled(page, 4, async () => {
    const chooser = page.waitForEvent('filechooser')
    await fileMenuItem(page, /^Import…/)
    await (
      await chooser
    ).setFiles({ name: 'long-tune.abc', mimeType: 'text/vnd.abc', buffer: Buffer.from(abc) })
    await expect(status).toHaveText('Importing “long-tune.abc”…', { timeout: 30_000 })
    await cancel.click()
    await expect(status).toHaveCount(0)
    await expect(cancel).toHaveCount(0)
  })
  // no new tab, no report, no error; the score and its history as they were
  await page.waitForTimeout(2000)
  await expect(tabs).toHaveCount(tabCount)
  await expect(page.locator('.tab[aria-selected="true"]')).toHaveAttribute('title', title ?? '')
  await expect(page.locator('[role="alertdialog"]')).toHaveCount(0)
  await expect(music.locator('.music-message')).toHaveCount(0)
  await expect(music.locator('.music-system')).toHaveCount(systems)
  expect(await undo.isEnabled()).toBe(undoEnabled)
})
