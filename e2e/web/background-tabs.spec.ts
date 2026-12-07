// SPDX-License-Identifier: Apache-2.0
// Background tabs rest (docs/spec/shell.md, Tabs; docs/testing/background-tabs.md): a tab
// behind another is only hidden, so the browser does not slow it; its editor stops its own
// loops. Counts the animation frames the page and every editor frame still run behind Home.
// Chromium only: the counts are what the measurement report compares.
import { expect, test, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { editor, fallbackFileApis, openFile, repoRoot } from './helpers'

test.use({ trace: 'off' })

/** counts every animation-frame callback in the page and its frames */
async function countFrames(page: Page) {
  await page.addInitScript(() => {
    const own = window as Window & { __frames?: number }
    own.__frames = 0
    const raf = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = (callback) =>
      raf((time) => {
        own.__frames! += 1
        callback(time)
      })
  })
}

const frames = async (page: Page) => {
  let total = 0
  for (const frame of page.frames())
    total += await frame
      .evaluate(() => (window as Window & { __frames?: number }).__frames ?? 0)
      .catch(() => 0)
  return total
}

/** animation frames per second over `seconds` */
async function frameRate(page: Page, seconds = 3) {
  const start = await frames(page)
  await page.waitForTimeout(seconds * 1000)
  return ((await frames(page)) - start) / seconds
}

test("a hidden tab's editor runs almost no animation frames", async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'frame counts are measured in Chromium')
  test.setTimeout(180_000)
  await fallbackFileApis(page)
  await countFrames(page)
  await page.goto('/')
  const home = await frameRate(page)

  // a workbook (in a frame) and a playing score (in the page), the two the measurement found
  // busiest behind
  await openFile(page, resolve(repoRoot, 'apps/sheets/fixtures/generated/compatibility-basic.xlsx'))
  const sheets = await editor(page, 'sheets')
  // in front and idle, the grid draws on change only, and a change is drawn
  // (about 4 frames/s remain, against 180 before; docs/testing/background-tabs.md)
  await page.waitForTimeout(2000)
  expect(await frameRate(page)).toBeLessThan(home + 10)
  // the worksheet's own canvas: the formula bar's comes first and redraws on the same change
  const grid = sheets.locator('canvas[id^="univer-sheet-main-canvas"]')
  const pixels = () => grid.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
  const idle = await pixels()
  await sheets.locator('body').evaluate(() => {
    const debug = (
      window as Window & {
        __gladofficeDebug?: {
          univerAPI?: {
            getActiveWorkbook(): {
              getActiveSheet(): { getRange(at: string): { setValue(value: string): void } }
            }
          }
        }
      }
    ).__gladofficeDebug
    debug!.univerAPI!.getActiveWorkbook().getActiveSheet().getRange('A1').setValue('Drawn')
  })
  await expect.poll(pixels).not.toBe(idle)
  await openFile(page, resolve(repoRoot, 'fixtures/music/morning-light.gladmusic'))
  const music = await editor(page, 'music')
  await music.getByRole('button', { name: 'Play', exact: true }).first().click()
  // the tab's playing report: Music reports what it plays, so the speaker is the tab's
  // playback control (shell.md, Tabs › Playing › Playback control on the tab)
  const playing = page.locator('.tab-playback[data-playback="playing"]')
  await expect(playing).toHaveCount(1, { timeout: 30_000 })
  await expect(playing).toHaveAccessibleName(/^Pause playback in morning-light/)

  // Home in front: both rest, and the score keeps sounding
  await page.evaluate(() => (location.hash = '#/home'))
  await expect(page.locator('.editor-panel:not([hidden])')).toHaveCount(0)
  await page.waitForTimeout(1000)
  expect(await frameRate(page)).toBeLessThanOrEqual(home + 2)
  await expect(playing).toHaveCount(1)
})
