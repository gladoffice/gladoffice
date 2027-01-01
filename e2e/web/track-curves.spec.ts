// SPDX-License-Identifier: Apache-2.0
// A track's volume and pan over time, drawn on the lane both editors share
// (docs/spec/audio.md, Curves; docs/spec/music/editor.md, Curves).
import { expect, test, type Locator, type Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { newScore, serializeText } from '@gladoffice/music-core'
import { writeWav } from '../../packages/audio-core/src/wav'
import { editor, fallbackFileApis, measure, openFile } from './helpers'

/** draws a fall: a point at the left, one further right and lower, then drags that one down */
async function fall(page: Page, lane: Locator) {
  const box = await measure(lane)
  const points = lane.locator('circle')
  await page.mouse.click(box.x + 40, box.y + 10)
  await expect(points).toHaveCount(1)
  await page.mouse.click(box.x + 200, box.y + 30)
  await expect(points).toHaveCount(2)
  await page.mouse.move(box.x + 200, box.y + 30)
  await page.mouse.down()
  // inside the window: Playwright's Firefox reports a place outside it as 0, -86
  await page.mouse.move(box.x + 200, box.y + box.height - 1, { steps: 4 })
  await page.mouse.up()
  await expect(points.nth(1)).toHaveAttribute('aria-valuetext', /, -60 dB$/)
}

test('a volume curve is drawn under a track of the Audio editor and undone', async ({
  page,
}, testInfo) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const path = testInfo.outputPath('tone.wav')
  const tone = Float32Array.from({ length: 48000 * 4 }, (_, i) => 0.4 * Math.sin(i / 20))
  await writeFile(path, writeWav([tone, tone], 48000))
  await openFile(page, path)
  const audio = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="audio"]')
  await audio.locator('[data-command="track.curves"]').click()
  const lane = audio.locator('.curve-lane')
  await fall(page, lane)
  await page.screenshot({ path: testInfo.outputPath('audio-curve.png') })
  await audio.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(lane.locator('circle').nth(1)).not.toHaveAttribute('aria-valuetext', /, -60 dB$/)
})

test('a volume curve is drawn under the piano roll for an accompaniment track', async ({
  page,
}, testInfo) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const path = testInfo.outputPath('curve.gladmusic')
  await writeFile(path, serializeText(newScore('Curve')))
  await openFile(page, path)
  const music = await editor(page, 'music')
  await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })
  await music.locator('[data-command="music.pianoRoll"]').click()
  await music.locator('[data-command="music.curves"]').click()
  await music.locator('.roll-curve [role="combobox"]').first().click()
  await page.getByRole('option', { name: 'Pad', exact: true }).click()
  const lane = music.locator('.curve-lane')
  await fall(page, lane)
  await page.screenshot({ path: testInfo.outputPath('music-curve.png') })
  // the other tracks have none
  await music.locator('.roll-curve [role="combobox"]').first().click()
  await page.getByRole('option', { name: 'Bass', exact: true }).click()
  await expect(lane.locator('circle')).toHaveCount(0)
})
