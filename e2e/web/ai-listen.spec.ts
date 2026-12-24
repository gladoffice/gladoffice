// SPDX-License-Identifier: Apache-2.0
// An AI edit in Audio and Music heard before and after it, then kept or discarded
// (docs/spec/ai.md, Hear an AI edit before it is kept). The provider is a mock.
import { writeFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { writeWav } from '../../packages/audio-core/src/wav'
import { editor, fallbackFileApis, openFile } from './helpers'
import { configureProvider, mockMessages, textReply, toolReply } from './agent-helpers'

test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** Asks the open tab's assistant, and gives the row that offers the edit. */
async function ask(page: Page, text: string) {
  await configureProvider(page)
  await page.locator('#ai-button').click()
  const dock = page.locator('#agent-dock')
  const composer = dock.getByRole('textbox', { name: 'Your message' })
  await expect(composer).toBeFocused()
  await composer.fill(text)
  await composer.press('Enter')
  const row = dock.getByRole('group', { name: 'Hear the AI edit' })
  const button = (name: string) => row.getByRole('button', { name, exact: true })
  await expect(button('After')).toHaveAttribute('aria-pressed', 'true')
  await expect(button('Before')).toBeEnabled()
  return { dock, composer, row, button }
}

test('Audio: an AI edit is heard before and after, then discarded', async ({ page }, testInfo) => {
  const rate = 8000
  const tone = Float32Array.from(
    { length: rate * 60 },
    (_, i) => 0.2 * Math.sin((2 * Math.PI * 440 * i) / rate),
  )
  const path = testInfo.outputPath('tone.wav')
  await writeFile(path, writeWav([tone], rate))
  await mockMessages(page, [
    toolReply('audio_apply', { ops: [{ op: 'gain', track: 't1', from: 0, to: 60, db: -6 }] }),
    toolReply('audio_apply', { ops: [{ op: 'delete', track: 't1', from: 50, to: 60 }] }),
    textReply('Quieter, and ten seconds shorter.'),
  ])
  await page.goto('/')
  await openFile(page, path)
  const audio = await editor(page, 'audio')
  const playback = audio.getByRole('toolbar', { name: 'Playback' })
  const undo = audio.getByRole('button', { name: 'Undo', exact: true })
  await expect(playback).toContainText('Length 1:00.000')
  const { dock, composer, row, button } = await ask(page, 'Make it quieter and shorter')
  await expect(playback).toContainText('Length 0:50.000')

  // what plays goes on while the other side is made, and after it
  await playback.getByRole('button', { name: 'Play', exact: true }).click()
  const pause = playback.getByRole('button', { name: 'Pause', exact: true })
  await expect(pause).toBeVisible()
  await button('Before').click()
  await expect(button('Before')).toHaveAttribute('aria-pressed', 'true')
  await expect(playback).toContainText('Length 1:00.000')
  await expect(pause).toBeVisible()
  await button('After').click()
  await expect(playback).toContainText('Length 0:50.000')
  await pause.click()

  await button('Discard').click()
  await expect(row).toHaveCount(0)
  await expect(composer).toBeFocused()
  await expect(playback).toContainText('Length 1:00.000')
  await expect(undo).toBeDisabled()
  await expect(dock.getByRole('button', { name: 'Undo run' })).toHaveCount(0)
})

test('Music: an AI edit is heard before and after, then kept', async ({ page }) => {
  await mockMessages(page, [
    toolReply('music_apply', { ops: [{ op: 'setGlobal', bpm: 60 }] }),
    toolReply('music_apply', { ops: [{ op: 'setGlobal', bpm: 48 }] }),
    textReply('Half as fast now.'),
  ])
  await page.goto('/')
  await openFile(page, 'fixtures/music/morning-light.gladmusic')
  const music = await editor(page, 'music')
  const tempo = music.getByRole('spinbutton', { name: 'Tempo' })
  const undo = music.getByRole('button', { name: 'Undo', exact: true })
  await expect(tempo).toHaveValue('96')
  const { composer, row, button } = await ask(page, 'Play it half as fast')
  await expect(tempo).toHaveValue('48')

  // with the keyboard alone
  await button('Before').focus()
  await page.keyboard.press('Enter')
  await expect(button('Before')).toHaveAttribute('aria-pressed', 'true')
  await expect(button('Before')).toBeFocused()
  await expect(tempo).toHaveValue('96')
  // the person's own Redo shows the other side
  await music.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(button('After')).toHaveAttribute('aria-pressed', 'true')
  await expect(tempo).toHaveValue('48')

  await button('Before').click()
  await expect(tempo).toHaveValue('96')
  await button('Keep').click()
  await expect(row).toHaveCount(0)
  await expect(composer).toBeFocused()
  await expect(tempo).toHaveValue('48')
  // two batches, one step
  await undo.click()
  await expect(tempo).toHaveValue('96')
  await expect(undo).toBeDisabled()
})
