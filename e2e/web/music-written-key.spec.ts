// SPDX-License-Identifier: Apache-2.0
// A transposing part in its written key (docs/spec/music/format-ops.md, Tracks › Written key).
import { expect, test } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { newScore, serializeText } from '@gladoffice/music-core'
import { editor, fallbackFileApis, openFile } from './helpers'

test('a part set to B♭ shows and takes the notes its player reads', async ({ page }, testInfo) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const doc = newScore('Clarinet')
  doc.sections[0]!.bars[0]!.notes.melody = [60, 64, 67, 72].map((pitch) => ({
    pitch,
    dur: { base: 4 },
  }))
  const path = testInfo.outputPath('clarinet.gladmusic')
  await writeFile(path, serializeText(doc))
  await openFile(page, path)
  const music = await editor(page, 'music')
  const system = music.locator('.music-system-svg').first()
  const melody = system.locator('[data-track="melody"]')
  await expect(melody.locator('.vf-stavenote')).not.toHaveCount(0, { timeout: 60_000 })
  await expect(system.locator('.vf-keysignature text')).toHaveCount(0)

  const track = music.locator('.music-track[data-track="melody"]')
  await track.locator('[data-command="music.track.settings"]').click()
  await track.getByRole('combobox', { name: 'Written for' }).click()
  await page.getByRole('option', { name: 'B♭ (−2)' }).click()
  // C major sounds; the clarinet reads D major, the other staves keep theirs
  await expect(system.locator('.vf-keysignature text')).toHaveCount(2)
  const status = music.locator('.music-status')
  // the score takes the click over the drawing
  const head = (await melody.locator('.vf-notehead').first().boundingBox())!
  await page.mouse.click(head.x + head.width / 2, head.y + head.height / 2)
  await expect(status).toContainText('D4')
  await page.screenshot({ path: testInfo.outputPath('written.png') })

  // the letter C on this staff is D major's C sharp
  await page.keyboard.press('c')
  await page.keyboard.press('ArrowLeft')
  await expect(status).toContainText('C#4')
  await page.screenshot({ path: testInfo.outputPath('typed.png') })

  // the piano roll shows and takes notes as they sound
  await music.getByRole('button', { name: 'Piano roll' }).click()
  await expect(status).toContainText('B3')
  await page.keyboard.press('c')
  await page.keyboard.press('ArrowLeft')
  await expect(status).toContainText('C4')
})
