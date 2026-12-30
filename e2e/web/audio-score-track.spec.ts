// SPDX-License-Identifier: Apache-2.0
// A song as a track of the Audio editor (docs/spec/audio.md, Score tracks).
import { expect, test } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { newScore, serializeText } from '@gladoffice/music-core'
import { writeWav } from '../../packages/audio-core/src/wav'
import { fallbackFileApis, openFile } from './helpers'

test.slow()

test('a score goes in beside a recording, is edited in a linked tab and renders again', async ({
  page,
}, testInfo) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const take = testInfo.outputPath('take.wav')
  await writeFile(take, writeWav([new Float32Array(44100).fill(0.1)], 44100))
  await openFile(page, take)
  const doc = newScore('Cue')
  doc.sections[0]!.bars = doc.sections[0]!.bars.slice(0, 2)
  doc.sections[0]!.bars[0]!.notes.melody = [{ pitch: 60, dur: { base: 1 } }]
  const song = testInfo.outputPath('cue.gladmusic')
  await writeFile(song, serializeText(doc))

  const audio = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="audio"]')
  const chooser = page.waitForEvent('filechooser')
  await audio.locator('[data-command="toolbar.importAudio"]').click()
  await (await chooser).setFiles(song)
  await expect(audio.locator('.au-track')).toHaveCount(2, { timeout: 60_000 })
  await expect(audio.locator('.au-name').nth(1)).toHaveText('cue')
  const length = audio.locator('.au-length')
  const before = await length.textContent()

  await audio
    .locator('.au-wave')
    .nth(1)
    .dblclick({ position: { x: 60, y: 20 } })
  const music = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="music"]')
  await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })
  await page.screenshot({ path: testInfo.outputPath('linked.png') })
  // half as fast: twice as long
  const tempo = music.locator('[data-command="music.tempo"]')
  await tempo.fill('50')
  await tempo.press('Enter')
  await page.keyboard.press('Control+s')
  await expect(page.locator('#notices')).toContainText('Music updated from its editing tab', {
    timeout: 60_000,
  })
  await page.locator('.editor-panel:not([hidden]) [data-linked-chip]').click()
  await expect(length).not.toHaveText(before!)
  await page.screenshot({ path: testInfo.outputPath('back.png') })
  await audio.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(length).toHaveText(before!)
})
