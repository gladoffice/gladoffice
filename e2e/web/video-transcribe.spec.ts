// SPDX-License-Identifier: Apache-2.0
// Transcribe speech… on a video's Captions row (docs/spec/stt.md, 4): it runs behind the
// editor, Cancel stops it, and with the real models a narration comes back as captions.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { writeWav } from '@gladoffice/audio-core/wav'
import { createDocument } from '../../packages/artboard/src/utils/factory'
import type { ArtboardDocument } from '../../packages/artboard/src/types'
import { dropFile, editor, fallbackFileApis, featureVideo, featureVideoOff } from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

test.skip(!featureVideo, featureVideoOff)

/** a four-second video, with a second of a quiet tone on the Voice lane when `voice` */
function video(voice: boolean): ArtboardDocument {
  const doc = createDocument({ name: 'Spoken', width: 1920, height: 1080 })
  doc.kind = 'video'
  doc.pages[0]!.advanceAfter = 4000
  if (!voice) return doc
  const tone = Float32Array.from({ length: 8000 }, (_, i) => 0.1 * Math.sin(i / 3))
  const src = `data:audio/wav;base64,${Buffer.from(writeWav([tone], 8000)).toString('base64')}`
  const level = { volume: 1, fadeIn: 0, fadeOut: 0, loop: false }
  const at = { start: 0, duration: 1000, offset: 0 }
  return { ...doc, audio: [{ id: 'take', track: 'voice', src, name: 'Take 1', ...at, ...level }] }
}

async function open(page: Page, doc: ArtboardDocument): Promise<FrameLocator> {
  await fallbackFileApis(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await dropFile(page, `${doc.name}.glad`, gladBytes(doc), GLAD_MIME)
  const frame = await editor(page, 'design')
  await expect(frame.locator('[data-caption-row]')).toBeVisible({ timeout: 30_000 })
  return frame
}

async function chooseTranscribe(frame: FrameLocator) {
  await frame.locator('[data-caption-menu]').click()
  await frame.getByRole('menuitem', { name: 'Transcribe speech…' }).click()
}

test.describe('with a download that does not end', () => {
  // the worker's requests must reach the routes below, not the service worker
  test.use({ serviceWorkers: 'block' })

  test('Transcribe speech runs behind the editor, and Cancel stops it', async ({ page }) => {
    // the build may carry no speech models: list one whose pieces never come
    const names = ['vocab.tiktoken', 'vad.onnx', 'encoder.onnx', 'decoder.onnx', 'config.json']
    const listed = names.map((name, i) => {
      const path = `stt/${i < 2 ? '' : 'base/'}${name}`
      return [path, [{ url: `models/unending/${path}`, size: 1_000_000, sha256: '0'.repeat(64) }]]
    })
    await page.route('**/downloads.json', async (route) => {
      const list = (await (await route.fetch()).json()) as Record<string, unknown>
      await route.fulfill({ json: { ...list, ...Object.fromEntries(listed) } })
    })
    await page.route('**/models/unending/**', () => {})

    const frame = await open(page, video(true))
    await chooseTranscribe(frame)
    const run = frame.locator('[data-captions-transcribe] [data-transcribe-run]')
    await expect(run).toBeEnabled({ timeout: 30_000 })
    await run.click()
    await expect(run).toHaveCount(0)
    const notice = frame.locator('[data-transcribe-step]')
    await expect(notice).toBeVisible()

    // the video is edited meanwhile
    const row = frame.locator('[data-caption-row]')
    await row.locator('[data-add-caption]').click()
    const text = row.locator('[data-cue-editor]')
    await expect(text).toBeFocused()
    await text.fill('Typed meanwhile')
    await text.press('Enter')
    await expect(row.locator('[data-cue]')).toHaveCount(1)

    // choosing it again leads to the one that runs
    await chooseTranscribe(frame)
    const cancel = notice.locator('[data-transcribe-cancel]')
    await expect(cancel).toBeFocused()
    await expect(run).toHaveCount(0)
    await cancel.click()
    await expect(notice).toHaveCount(0)
    await expect(row.locator('[data-cue]')).toContainText('Typed meanwhile')
    await page.unrouteAll({ behavior: 'ignoreErrors' })
  })
})

test('Transcribe speech replaces the captions with the words of a narration', async ({ page }) => {
  test.setTimeout(600_000)
  const frame = await open(page, video(false))
  await chooseTranscribe(frame)
  const dialog = frame.locator('[data-captions-transcribe]')
  const run = dialog.locator('[data-transcribe-run]')
  // Transcribe shows until the list is read, then goes when the build has no models
  await expect(run.and(frame.locator(':enabled')).or(dialog.locator('p').first())).toBeVisible()
  await expect(run.and(frame.locator(':disabled'))).toHaveCount(0, { timeout: 30_000 })
  test.skip((await run.count()) === 0, 'this build ships no speech models (pack stt)')
  await dialog.locator('.gladoffice-dialog-actions button').first().click()

  const voice = frame.locator('[data-audio-lane="voice"]')
  await voice.locator('[data-add-clip]').click()
  await frame.locator('[data-add-clip-menu="voice"] [data-voice-narration]').click()
  const speech = frame.locator('[data-speech-dialog="narration"]')
  await expect(speech.locator('[data-speech-text], [data-speech-missing]').first()).toBeVisible({
    timeout: 30_000,
  })
  test.skip(
    (await speech.locator('[data-speech-missing]').count()) > 0,
    'this build ships no speech files (pack tts)',
  )
  await speech.locator('[data-speech-text]').fill('The quick brown fox jumps over the lazy dog.')
  await speech.locator('[data-speech-generate]').click()
  await expect(voice.locator('[data-clip]')).toHaveCount(1, { timeout: 240_000 })

  await chooseTranscribe(frame)
  await expect(run).toBeEnabled({ timeout: 30_000 })
  await run.click()
  // the narration brought its captions: they are replaced only when the person says so
  await frame.getByRole('button', { name: 'Replace', exact: true }).click()
  const notice = frame.locator('[data-transcribe-step]')
  await expect(notice).toBeVisible()
  await expect(notice).toHaveCount(0, { timeout: 300_000 })
  const cues = frame.locator('[data-cue]')
  expect((await cues.allTextContents()).join(' ').replace(/\s+/g, ' ')).toMatch(
    /quick brown fox jumps over the lazy dog/i,
  )
})
