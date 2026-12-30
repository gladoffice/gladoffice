// SPDX-License-Identifier: Apache-2.0
// What runs with time runs left to right in a right-to-left interface too: the score and the
// piano (docs/spec/music/score-model.md), the video's timeline (docs/spec/video.md, 3) and the
// audio tracks (docs/spec/audio.md, Editor).
import { expect, test } from '@playwright/test'
import { writeWav } from '../../packages/audio-core/src/wav'
import { dropFile, editor, fallbackFileApis, featureVideo, featureVideoOff } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.addInitScript(() => localStorage.setItem('gladoffice.ui.language', 'ar'))
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
})

test('the score and the piano run left to right in the Arabic interface', async ({ page }) => {
  await page.locator('.create-card[data-kind="music"]').click()
  const music = await editor(page, 'music')
  const system = music.locator('.music-system').first()
  const number = system.locator('.music-bar-number').first()
  await expect(number).toBeVisible({ timeout: 60_000 })
  // a clef, a notehead or a word drawn from its x stands to the right of it
  const behind = await system.locator('.music-system-svg svg text').evaluateAll((texts) =>
    (texts as SVGTextElement[])
      .filter((t) => t.textContent && (t.getAttribute('text-anchor') ?? 'start') === 'start')
      .map((t) => {
        const box = t.getBBox()
        return box.x + box.width / 2 - Number(t.getAttribute('x'))
      }),
  )
  expect(behind.length).toBeGreaterThan(5)
  expect(behind.filter((d) => d < 0)).toEqual([])
  // a bar's number stands at the start of its bar
  const inset = await number.evaluate((button) => {
    const range = document.createRange()
    range.selectNodeContents(button)
    return range.getBoundingClientRect().left - button.getBoundingClientRect().left
  })
  expect(inset).toBeLessThan(10)

  await music.locator('[data-command="music.pianoKeyboard"]').click()
  const key = (pitch: number) => music.locator(`.music-piano-key[data-pitch="${pitch}"]`)
  await expect(key(60)).toBeInViewport()
  const x = async (pitch: number) => (await key(pitch).boundingBox())!.x
  expect(await x(61)).toBeGreaterThan(await x(60))
  expect(await x(62)).toBeGreaterThan(await x(61))
})

test('the video timeline keeps its playhead and scene span at their times in the Arabic interface', async ({
  page,
}) => {
  test.skip(!featureVideo, featureVideoOff)
  await page.locator('.create-card[data-kind="movie"]').click()
  const video = await editor(page, 'design')
  const ruler = video.locator('[data-video-timeline] .ruler')
  await expect(ruler).toBeVisible({ timeout: 60_000 })
  const x = async (selector: string) => (await video.locator(selector).first().boundingBox())!.x
  const start = (await ruler.boundingBox())!
  expect(Math.abs((await x('[data-playhead]')) - start.x)).toBeLessThan(2)
  expect(Math.abs((await x('.scene-span')) - (await x('.scene')))).toBeLessThan(2)
  // a press on the ruler puts the playhead under the pointer
  await page.mouse.click(start.x + 90, start.y + start.height / 2)
  await expect
    .poll(async () => Math.abs((await x('[data-playhead]')) - start.x - 90))
    .toBeLessThan(8)
})

test('the audio tracks scroll through their time in the Arabic interface', async ({ page }) => {
  const tone = Float32Array.from({ length: 88_200 }, (_, i) => 0.3 * Math.sin(i / 16))
  await dropFile(page, 'tone.wav', writeWav([tone], 44_100), 'audio/wav')
  const audio = await editor(page, 'audio')
  await expect(audio.locator('.au-wave')).toBeVisible()
  await audio.locator('[data-command="menu.edit"]').click()
  await audio.locator('[data-command="toolbar.addLabel"]').click()
  await audio.locator('.au-label-field').press('Enter')
  const label = audio.locator('.au-label')
  const x = async () => (await label.boundingBox())!.x
  const before = await x()
  const bar = audio.locator('.au-hscroll')
  await bar.evaluate((el) => (el.scrollLeft = 20))
  await expect.poll(async () => Math.round(before - (await x()))).toBe(20)
  expect(await bar.evaluate((el) => el.scrollLeft)).toBe(20)
})
