// SPDX-License-Identifier: Apache-2.0
// Zoom and system spacing (docs/spec/music.md): the status bar's zoom group, Ctrl+wheel,
// the keys and a two-finger pinch zoom the score; clicks still write at the right pitch;
// Fit width (up to 100 %) is selected on open, stays put through resizes, and a manual zoom
// deselects it.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { newScore, serializeText, type MusicDoc } from '@gladoffice/music-core'
import { editor, fallbackFileApis, measure, openFile } from './helpers'

test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium only (CDP touch)')

async function open(page: Page, path: string, doc: MusicDoc): Promise<Locator> {
  await writeFile(path, serializeText(doc))
  await openFile(page, path)
  const music = await editor(page, 'music')
  await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })
  return music
}

/** A melody alone, empty, over two bars of chords: it fits at 100 %. */
function emptySong(): MusicDoc {
  const doc = newScore('Zoom')
  doc.sections[0]!.bars = doc.sections[0]!.bars.slice(0, 2)
  doc.tracks = doc.tracks.filter((t) => t.kind === 'notes').slice(0, 1)
  return doc
}

/** The first system's melody staff: its top line and half a space, on screen. */
async function staff(music: Locator) {
  const box = await measure(music.locator('.music-system-svg').first().locator('.vf-stave').first())
  return { top: box.y, half: box.height / 8 }
}

async function eventX(music: Locator, n: number): Promise<number> {
  const note = music
    .locator('.music-system-svg')
    .first()
    .locator('[data-track="melody"] .vf-stavenote')
    .nth(n)
  const box = await measure(note)
  return box.x + Math.min(box.width / 2, 8)
}

/** No system runs past the score area's width. */
async function fitsWidth(music: Locator): Promise<void> {
  // the new zoom applies to the old drawing until the systems are laid out for it
  await expect
    .poll(() => music.locator('.music-score').evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeLessThanOrEqual(1)
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('music zoom: the status bar and Ctrl+wheel zoom the score, clicks still write at the right pitch', async ({
  page,
}, testInfo) => {
  const music = await open(page, testInfo.outputPath('zoom.gladmusic'), emptySong())
  const group = music.locator('.music-status [data-zoom-group]')
  const percent = group.locator('[data-zoom-percent]')
  const paper = music.locator('.music-paper')
  // from 100 % (Ctrl+Alt+1; a score opens at Fit width (up to 100 %), its own test below)
  await expect(percent).toBeVisible()
  await music.locator('.music-score').focus()
  await page.keyboard.press('Control+Alt+Digit1')
  await expect(percent).toHaveText('100%')
  const before = (await music.locator('.vf-stave').first().boundingBox())!

  await group.getByRole('button', { name: 'Zoom in' }).click()
  await group.getByRole('button', { name: 'Zoom in' }).click()
  await expect(percent).toHaveText('120%')
  await expect(paper).toHaveCSS('zoom', '1.2')
  // the staff is drawn larger and the systems still fit the width
  await expect
    .poll(async () => (await measure(music.locator('.vf-stave').first())).height)
    .toBeCloseTo(before.height * 1.2, 0)
  await fitsWidth(music)

  // clicks at 120 % write at the pitch under the pointer
  const status = music.locator('.music-status')
  let { top, half } = await staff(music)
  await page.mouse.click(await eventX(music, 0), top + 1 * half)
  await expect(status).toContainText('A, bar 1, note 1: Rest, Whole note')
  await music.getByRole('button', { name: 'Quarter note', exact: true }).click()
  // drawn too: bar 1's four quarter rests (it had one rest)
  await expect(
    music
      .locator('.music-system-svg')
      .first()
      .locator('[data-track="melody"] .vf-stavenote')
      .nth(3),
  ).toBeAttached()
  ;({ top, half } = await staff(music))
  // E5 is a step under the top line, C5 three
  await page.mouse.click(await eventX(music, 0), top + 1 * half)
  await expect(status).toContainText('note 2: Rest, Quarter note')
  ;({ top, half } = await staff(music))
  await page.mouse.click(await eventX(music, 1), top + 3 * half)
  await expect(status).toContainText('note 3: Rest, Quarter note')
  await page.keyboard.press('ArrowLeft')
  await expect(status).toContainText('bar 1, note 2: C5, Quarter note')
  await page.keyboard.press('ArrowLeft')
  await expect(status).toContainText('bar 1, note 1: E5, Quarter note')

  // Ctrl+wheel over the score: a notch is one step, and the page itself never zooms
  const area = (await music.locator('.music-score').boundingBox())!
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -100)
  await expect(percent).toHaveText('130%')
  await page.waitForTimeout(300)
  await page.mouse.wheel(0, 100)
  await expect(percent).toHaveText('120%')
  await page.keyboard.up('Control')
  expect(await page.evaluate(() => window.visualViewport?.scale ?? 1)).toBe(1)
  await fitsWidth(music)

  // the keys: Ctrl+− zooms out, Ctrl+Alt+1 is 100 %
  await page.keyboard.press('Control+Minus')
  await expect(percent).toHaveText('110%')
  await page.keyboard.press('Control+Equal')
  await page.keyboard.press('Control+Alt+Digit1')
  await expect(percent).toHaveText('100%')

  // Ctrl+wheel over the banner above the score and over the status bar zooms the score too,
  // never the page (the owner's bug: there the browser zoomed the page)
  for (const place of [music.locator('.music-banner').first(), music.locator('.music-status')]) {
    if (!(await place.count())) continue
    const box = (await place.boundingBox())!
    await page.mouse.move(box.x + 20, box.y + box.height / 2)
    await page.keyboard.down('Control')
    await page.mouse.wheel(0, -100)
    await page.keyboard.up('Control')
    await expect(percent).toHaveText('110%')
    await page.waitForTimeout(300)
    await page.keyboard.press('Control+Alt+Digit1')
    await expect(percent).toHaveText('100%')
  }

  // zoomed out, more bars on a line: the slider's left end is 50 %
  await page.keyboard.press('Control+Minus')
  await page.keyboard.press('Control+Minus')
  await expect(percent).toHaveText('80%')
  await fitsWidth(music)
})

test('music zoom: Fit width (up to 100 %) is selected on open, stays at most 100 % and still through resizes, a manual zoom deselects it and Ctrl+0 selects it again', async ({
  page,
}, testInfo) => {
  // owner decision and the batch36 dry-run bug (2026-11-20): Canon in D's fit swung
  // between 93 % and 95 % for ever after a resize
  const doc = newScore('Wide')
  const melody = doc.tracks.find((t) => t.kind === 'notes')!
  doc.tracks = Array.from({ length: 6 }, (_, k) => ({
    ...structuredClone(melody),
    id: `t${k}`,
    name: `Part ${k + 1}`,
  }))
  const music = await open(page, testInfo.outputPath('wide.gladmusic'), doc)
  const group = music.locator('.music-status [data-zoom-group]')
  const percent = group.locator('[data-zoom-percent]')
  const fit = group.getByRole('button', { name: 'Fit width (up to 100 %)' })
  await expect(fit).toHaveAttribute('aria-pressed', 'true')
  await expect(fit).toHaveAttribute('title', /Ctrl\+0|⌘0/)
  const value = async () => parseInt((await percent.textContent()) ?? '', 10)
  /** the zoom after a resize, read until it holds still for a second */
  const settled = async () => {
    let last = await value()
    for (let i = 0; i < 10; i++) {
      await page.waitForTimeout(200)
      const now = await value()
      if (now === last && i >= 4) return now
      last = now
    }
    throw new Error(`the zoom never settled (last ${last}%)`)
  }
  for (const [width, height] of [
    [1600, 900],
    [1000, 700],
    [900, 640],
    [1280, 800],
  ]) {
    await page.setViewportSize({ width, height })
    const zoom = await settled()
    expect(zoom).toBeLessThanOrEqual(100)
    expect(zoom).toBeGreaterThanOrEqual(50)
  }
  // a manual zoom deselects it, and the zoom then stays through a resize
  await group.getByRole('button', { name: 'Zoom in' }).click()
  await expect(fit).toHaveAttribute('aria-pressed', 'false')
  const manual = await value()
  await page.setViewportSize({ width: 1000, height: 700 })
  expect(await settled()).toBe(manual)
  // Ctrl+0 selects it again
  await music.locator('.music-score').focus()
  await page.keyboard.press('Control+Digit0')
  await expect(fit).toHaveAttribute('aria-pressed', 'true')
  expect(await settled()).toBeLessThanOrEqual(100)
})

test('music zoom: two-finger pinch zooms the score on touch', async ({ page }, testInfo) => {
  const music = await open(page, testInfo.outputPath('pinch.gladmusic'), emptySong())
  const percent = music.locator('.music-status [data-zoom-percent]')
  await expect(percent).toBeVisible()
  await music.locator('.music-score').focus()
  await page.keyboard.press('Control+Alt+Digit1')
  await expect(percent).toHaveText('100%')
  const melody = music.locator('[data-track="melody"] .vf-stavenote')
  const events = await melody.count()
  const box = (await music.locator('.music-system-svg').first().boundingBox())!
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  const cdp = await page.context().newCDPSession(page)
  const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd', spread: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints:
        type === 'touchEnd'
          ? []
          : [
              { x: cx - spread, y: cy, id: 1 },
              { x: cx + spread, y: cy, id: 2 },
            ],
    })
  // fingers apart: zoom in
  await touch('touchStart', 40)
  for (let spread = 45; spread <= 80; spread += 5) await touch('touchMove', spread)
  await touch('touchEnd', 0)
  await expect.poll(async () => parseInt((await percent.textContent()) ?? '', 10)).toBe(200)
  // together: zoom out
  await touch('touchStart', 80)
  for (let spread = 75; spread >= 40; spread -= 5) await touch('touchMove', spread)
  await touch('touchEnd', 0)
  await expect.poll(async () => parseInt((await percent.textContent()) ?? '', 10)).toBe(100)
  // the page's own zoom is untouched, and the pinch wrote nothing
  expect(await page.evaluate(() => window.visualViewport?.scale ?? 1)).toBe(1)
  await expect(melody).toHaveCount(events)
})
