// SPDX-License-Identifier: Apache-2.0
// Zoom and system spacing (docs/spec/music.md): the status bar's zoom group, Ctrl+wheel,
// the keys and a two-finger pinch zoom the score; clicks still write at the right pitch;
// a twelve-track score opens fitted (no fit button: Ctrl/⌘+0).
import { expect, test, type Locator, type Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { newScore, serializeText, type MusicDoc } from '@gladoffice/music-core'
import { editor, fallbackFileApis, openFile } from './helpers'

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
  const box = (await music
    .locator('.music-system-svg')
    .first()
    .locator('.vf-stave')
    .first()
    .boundingBox())!
  return { top: box.y, half: box.height / 8 }
}

async function eventX(music: Locator, n: number): Promise<number> {
  const note = music
    .locator('.music-system-svg')
    .first()
    .locator('[data-track="melody"] .vf-stavenote')
    .nth(n)
  const box = (await note.boundingBox())!
  return box.x + Math.min(box.width / 2, 8)
}

/** No system runs past the score area's width. */
async function fitsWidth(music: Locator): Promise<void> {
  const overflow = await music
    .locator('.music-score')
    .evaluate((el) => el.scrollWidth - el.clientWidth)
  expect(overflow).toBeLessThanOrEqual(1)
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
  // a melody opens fitted at 100 %
  await expect(percent).toHaveText('100%')
  // no fit button: Ctrl/⌘+0 is the zoom a score opens with (owner decision, 2026-11-20)
  await expect(group.getByRole('button', { name: 'Fit width & height' })).toHaveCount(0)
  const before = (await music.locator('.vf-stave').first().boundingBox())!

  await group.getByRole('button', { name: 'Zoom in' }).click()
  await group.getByRole('button', { name: 'Zoom in' }).click()
  await expect(percent).toHaveText('120%')
  await expect(paper).toHaveCSS('zoom', '1.2')
  // the staff is drawn larger and the systems still fit the width
  await expect
    .poll(async () => (await music.locator('.vf-stave').first().boundingBox())!.height)
    .toBeCloseTo(before.height * 1.2, 0)
  await fitsWidth(music)

  // clicks at 120 % write at the pitch under the pointer
  const status = music.locator('.music-status')
  let { top, half } = await staff(music)
  await page.mouse.click(await eventX(music, 0), top + 1 * half)
  await expect(status).toContainText('A, bar 1, note 1: Rest, Whole note')
  await music.getByRole('button', { name: 'Quarter note', exact: true }).click()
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

  // the keys: Ctrl+− zooms out, Ctrl+0 fits again
  await page.keyboard.press('Control+Minus')
  await expect(percent).toHaveText('110%')
  await page.keyboard.press('Control+Digit0')
  await expect(percent).toHaveText('100%')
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

test('music zoom: a twelve-track score opens fitted with a whole system in view', async ({
  page,
}, testInfo) => {
  // tall enough for a whole twelve-staff system above 50 %
  await page.setViewportSize({ width: 1280, height: 1000 })
  const doc = newScore('Twelve')
  const melody = doc.tracks.find((t) => t.kind === 'notes')!
  doc.tracks = Array.from({ length: 12 }, (_, k) => ({
    ...structuredClone(melody),
    id: `t${k}`,
    name: `Part ${k + 1}`,
  }))
  for (const bar of doc.sections[0]!.bars)
    bar.notes = Object.fromEntries(
      doc.tracks.map((t, k) => [
        t.id,
        [67, 71, 69, 72].map((p) => ({ pitch: p - (k % 3) * 2, dur: { base: 4 as const } })),
      ]),
    )
  const music = await open(page, testInfo.outputPath('twelve.gladmusic'), doc)
  const group = music.locator('.music-status [data-zoom-group]')
  const percent = group.locator('[data-zoom-percent]')
  await expect(group.getByRole('button', { name: 'Fit width & height' })).toHaveCount(0)
  await expect.poll(async () => parseInt((await percent.textContent()) ?? '', 10)).toBeLessThan(100)
  const zoom = parseInt((await percent.textContent())!, 10)
  expect(zoom).toBeGreaterThanOrEqual(50)
  // the whole first system fits the score area's height
  const score = music.locator('.music-score')
  const view = await score.evaluate((el) => {
    const style = getComputedStyle(el)
    return el.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
  })
  const system = (await music.locator('.music-system-svg').first().boundingBox())!
  expect(system.height).toBeLessThanOrEqual(view + 1)
  await expect(music.locator('.music-system-svg').first().locator('.vf-stave')).toHaveCount(
    12 * (await music.locator('.music-system').first().locator('.music-bar-number').count()),
  )
  await fitsWidth(music)
  testInfo.annotations.push({
    type: 'twelve-track system',
    description: `${zoom}% fitted, system ${Math.round(system.height)} px on screen, view ${view} px`,
  })
})

test('music zoom: two-finger pinch zooms the score on touch', async ({ page }, testInfo) => {
  const music = await open(page, testInfo.outputPath('pinch.gladmusic'), emptySong())
  const percent = music.locator('.music-status [data-zoom-percent]')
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
