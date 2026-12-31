// SPDX-License-Identifier: Apache-2.0
// Background tabs rest (docs/spec/shell.md, Tabs; docs/testing/background-tabs.md): a tab
// behind another is only hidden, so the browser does not slow it; its editor stops its own
// loops, and comes back when its tab returns. Counts the animation frames and timers the page
// and every editor frame still run behind Home.
// Chromium only: the counts are what the measurement report compares.
import { expect, test, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { editor, fallbackFileApis, featureSvgAndVideo, openFile, repoRoot } from './helpers'
import { cell } from './sheets-helpers'
import { selection } from './sheets-nightly-helpers'

test.use({ trace: 'off' })

type Counted = Window & { __frames?: number; __timers?: number }

/** counts every animation-frame and timer callback in the page and its frames */
async function countFrames(page: Page) {
  await page.addInitScript(() => {
    const own = window as Counted
    own.__frames = 0
    own.__timers = 0
    const raf = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = (callback) =>
      raf((time) => {
        own.__frames! += 1
        callback(time)
      })
    for (const name of ['setTimeout', 'setInterval'] as const) {
      const set = window[name].bind(window) as (...args: unknown[]) => number
      ;(window as unknown as Record<string, unknown>)[name] = (
        handler: unknown,
        ...rest: unknown[]
      ) =>
        set(
          typeof handler === 'function'
            ? (...args: unknown[]) => {
                own.__timers! += 1
                ;(handler as (...a: unknown[]) => void)(...args)
              }
            : handler,
          ...rest,
        )
    }
  })
}

const total = async (page: Page, key: '__frames' | '__timers') => {
  let sum = 0
  for (const frame of page.frames())
    sum += await frame.evaluate((k) => (window as Counted)[k] ?? 0, key).catch(() => 0)
  return sum
}

/** animation frames and timer callbacks per second over `seconds` */
async function rates(page: Page, seconds = 3) {
  const frames = await total(page, '__frames')
  const timers = await total(page, '__timers')
  await page.waitForTimeout(seconds * 1000)
  return {
    frames: ((await total(page, '__frames')) - frames) / seconds,
    timers: ((await total(page, '__timers')) - timers) / seconds,
  }
}
const frameRate = async (page: Page, seconds = 3) => (await rates(page, seconds)).frames
/** The rate falls to `limit`: work left from opening or switching a tab ends first. */
const expectRest = (page: Page, limit: number, rate: 'frames' | 'timers' = 'frames') =>
  expect.poll(async () => (await rates(page))[rate], { timeout: 60_000 }).toBeLessThanOrEqual(limit)
/** Frames per second this machine gives the page now: at most 60, a few when it is busy. */
const machineRate = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((done) => {
        let frames = 0
        const start = performance.now()
        const tick = (now: number) => {
          if (now - start > 2000) return done((frames * 1000) / (now - start))
          frames += 1
          requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      }),
  )
/** What plays in front draws at least a third of the frames the machine gives. */
const expectPlaying = async (page: Page, home: number) => {
  const most = await machineRate(page)
  expect(await frameRate(page, 2)).toBeGreaterThan(home + most / 3)
}

/** the tab in front, to come back to */
const frontTab = async (page: Page) =>
  (await page.locator('.editor-panel:not([hidden])').getAttribute('id'))!.replace(/^panel-/, '')
const goHome = async (page: Page) => {
  await page.evaluate(() => (location.hash = '#/home'))
  await expect(page.locator('.editor-panel:not([hidden])')).toHaveCount(0)
  await page.waitForTimeout(1000)
}
const goTo = async (page: Page, tab: string) => {
  await page.evaluate((id) => (location.hash = `#/${id}`), tab)
  await expect(page.locator(`[id="panel-${tab}"]`)).toBeVisible()
}

test("a hidden tab's editor runs almost no animation frames", async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'frame counts are measured in Chromium')
  test.slow()
  await fallbackFileApis(page)
  await countFrames(page)
  await page.goto('/')
  const home = await frameRate(page)

  // a workbook (in a frame) and a playing score (in the page), the two the measurement found
  // busiest behind
  await openFile(page, resolve(repoRoot, 'apps/sheets/fixtures/generated/compatibility-basic.xlsx'))
  const sheets = await editor(page, 'sheets')
  const workbook = await frontTab(page)
  // in front and idle, the grid draws on change only, and a change is drawn
  // (about 4 frames/s remain, against 180 before; docs/testing/background-tabs.md)
  await expectRest(page, home + 10)
  // the worksheet's own canvas: the formula bar's comes first and redraws on the same change
  const grid = sheets.locator('canvas[id^="univer-sheet-main-canvas"]')
  const pixels = () => grid.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
  const write = (value: string) =>
    sheets.locator('body').evaluate((_body, text) => {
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
      debug!.univerAPI!.getActiveWorkbook().getActiveSheet().getRange('A1').setValue(text)
    }, value)
  const idle = await pixels()
  await write('Drawn')
  await expect.poll(pixels).not.toBe(idle)
  await openFile(page, resolve(repoRoot, 'fixtures/music/morning-light.gladmusic'))
  const music = await editor(page, 'music')
  const score = await frontTab(page)
  await music.getByRole('button', { name: 'Play', exact: true }).first().click()
  // the tab's playing report: Music reports what it plays, so the speaker is the tab's
  // playback control (shell.md, Tabs › Playing › Playback control on the tab)
  const playing = page.locator('.tab-playback[data-playback="playing"]')
  await expect(playing).toHaveCount(1, { timeout: 30_000 })
  await expect(playing).toHaveAccessibleName(/^Pause playback in morning-light/)

  // Home in front: both rest, and the score keeps sounding
  await goHome(page)
  await expectRest(page, home + 2)
  await expect(playing).toHaveCount(1)

  // back in front, each comes back: the score's cursor follows the music again, and the grid
  // draws a change
  await goTo(page, score)
  const cursor = music.locator('.music-cursor').first()
  const at = () => cursor.evaluate((el: HTMLElement) => el.style.transform + el.style.top)
  const placed = await at()
  await expect.poll(at).not.toBe(placed)
  await music.getByRole('button', { name: 'Pause', exact: true }).first().click()
  await goTo(page, workbook)
  // typed in the cell editor, as a person does, once the engine has parked and come back
  // the grid gets its size back a moment after its tab does
  await expect.poll(async () => (await grid.boundingBox())?.height).toBeGreaterThan(200)
  const box = (await grid.boundingBox())!
  const unselected = await pixels()
  await grid.click({ position: { x: box.width / 2, y: box.height / 2 } })
  await expect.poll(pixels).not.toBe(unselected)
  const typedIn = await selection(sheets)
  const before = await pixels()
  await page.keyboard.type('Back')
  await page.keyboard.press('Enter')
  // back on the cell, so that only its text differs
  await page.keyboard.press('ArrowUp')
  await expect.poll(() => selection(sheets)).toBe(typedIn)
  expect(await cell(sheets, typedIn)).toBe('Back')
  await expect.poll(pixels).not.toBe(before)
})

test('a playing video, a looping drawing and a playing GIF rest behind Home and play on in front', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'frame counts are measured in Chromium')
  test.skip(!featureSvgAndVideo, 'SVG or Video is off')
  test.slow()
  await fallbackFileApis(page)
  await countFrames(page)

  // a video of 30 s, paused, while Home's own rate is read
  await page.goto('/new/video')
  const video = await editor(page, 'design')
  const movie = await frontTab(page)
  const clock = video.locator('[data-video-timeline] [data-clock]')
  const length = video.getByRole('textbox', { name: 'Scene length', exact: true })
  await length.fill('30')
  await length.press('Enter')
  await expect(clock).toContainText('/ 0:30')
  await goHome(page)
  const home = await rates(page)

  // the video: behind, its playhead moves on a slow timer (its scene clips and sounds follow
  // it), with no frames; in front, every frame again
  const seconds = async () => {
    const [m, s] = (await clock.textContent())!.split('/')[0]!.trim().split(':')
    return Number(m) * 60 + Number(s)
  }
  await goTo(page, movie)
  await video
    .locator('[data-video-timeline]')
    .getByRole('button', { name: 'Play', exact: true })
    .click()
  await expect.poll(seconds).toBeGreaterThan(0)
  await goHome(page)
  const left = await seconds()
  await expectRest(page, home.frames + 2)
  // read while still behind: the clock moved on there
  expect(await seconds()).toBeGreaterThan(left + 2)
  await goTo(page, movie)
  await expectPlaying(page, home.frames)
  await video
    .locator('[data-video-timeline]')
    .getByRole('button', { name: 'Pause', exact: true })
    .click()

  // a drawing playing in a loop
  await openFile(page, resolve(repoRoot, 'e2e/fixtures/conversion-matrix/viewers/drawing.svg'))
  const svg = await editor(page, 'svg')
  const drawing = await frontTab(page)
  await svg.locator('[data-command="svg.mode.animate"]').click()
  const loop = svg.getByRole('button', { name: 'Loop playback' })
  if ((await loop.getAttribute('aria-pressed')) !== 'true') await loop.click()
  await svg.getByRole('button', { name: 'Play animation' }).click()
  await expectPlaying(page, home.frames)
  await goHome(page)
  await expectRest(page, home.frames + 2)
  await goTo(page, drawing)
  const timecode = svg.locator('.timeline-timecode')
  const time = await timecode.textContent()
  await expect.poll(() => timecode.textContent()).not.toBe(time)
  await svg.getByRole('button', { name: 'Pause animation' }).click()

  // an animated GIF (two frames of 0.2 s, forever) plays as it opens
  await openFile(page, resolve(repoRoot, 'e2e/fixtures/conversion-matrix/viewers/anim.gif'))
  const image = await editor(page, 'image')
  const picture = await frontTab(page)
  const shown = image.locator('.pe-frame-thumb[aria-current="true"]')
  await expect(shown).toHaveCount(1)
  await goHome(page)
  await expectRest(page, home.timers + 1, 'timers')
  await goTo(page, picture)
  const first = await shown.getAttribute('aria-label')
  await expect.poll(() => shown.getAttribute('aria-label')).not.toBe(first)
})
