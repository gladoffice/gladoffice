// SPDX-License-Identifier: Apache-2.0
// Record melody (docs/spec/music/hum.md): the microphone is a fake Chromium device playing a
// sung line from a file; the take is counted in, recorded, heard in the Worker, previewed and
// inserted as one undo step. Melody from audio file hears the same line from a picked WAV.
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { writeWav } from '@gladoffice/audio-core'
import { editor } from './helpers'

const RATE = 48_000
/** A line sung on the beat at 100 BPM, a breath between the notes, looped by Chromium. */
function sungLine(): Uint8Array {
  const pitches = [67, 69, 71, 72, 74, 72, 71, 69]
  const quarter = 0.6
  const samples = new Float32Array(Math.round(pitches.length * quarter * RATE))
  pitches.forEach((midi, n) => {
    const f = 440 * 2 ** ((midi - 69) / 12)
    const from = Math.round(n * quarter * RATE)
    const length = Math.round((quarter - 0.08) * RATE)
    for (let i = 0; i < length; i++) {
      const env = Math.min(1, i / 800, (length - i) / 800)
      const t = i / RATE
      samples[from + i] =
        0.3 * env * (Math.sin(2 * Math.PI * f * t) + 0.4 * Math.sin(4 * Math.PI * f * t))
    }
  })
  return writeWav([samples], RATE)
}

/**
 * Every request and socket the page opens from now on that could carry the take away or
 * fetch something for it (hum.md: "Nothing is uploaded and nothing is downloaded"): a request
 * with a body, any method but GET, or anything outside our own origin. The hum code's own
 * chunks are GETs from our origin, as every lazy module.
 */
function leaks(page: Page): string[] {
  const origin = new URL(page.url()).origin
  const seen: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.protocol === 'data:' || url.protocol === 'blob:') return
    if (request.method() !== 'GET' || request.postDataBuffer() || url.origin !== origin)
      seen.push(`${request.method()} ${request.url()}`)
  })
  page.on('websocket', (socket) => seen.push(`WebSocket ${socket.url()}`))
  return seen
}

const folder = join(process.env.TMPDIR ?? tmpdir(), 'gladoffice-music-hum')
mkdirSync(folder, { recursive: true })
const voice = join(folder, 'sung.wav')
writeFileSync(voice, sungLine())

// the fake microphone: Chromium flags, a launch option, so for the whole file
test.skip(({ browserName }) => browserName !== 'chromium', 'a fake microphone is Chromium’s')
test.use({
  launchOptions: [
    async ({ browserName }, use) =>
      use(
        browserName === 'chromium'
          ? {
              executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
              args: [
                '--use-fake-ui-for-media-stream',
                '--use-fake-device-for-media-stream',
                `--use-file-for-fake-audio-capture=${voice}`,
              ],
            }
          : {},
      ),
    { scope: 'worker' },
  ],
})
test.setTimeout(120_000)

test('Record melody counts in, records, previews and inserts as one undo step', async ({
  page,
}) => {
  await page.goto('/')
  await page.locator('.create-card[data-kind="music"]').click()
  const root = await editor(page, 'music')
  const record = root.locator('[data-command="music.recordMelody"]')
  await expect(record).toBeVisible({ timeout: 60_000 })
  const undo = root.locator('[data-command="quick.undo"]')
  await expect(undo).toBeDisabled()
  const sent = leaks(page)

  await record.click()
  const dialog = root.locator('.music-hum')
  await expect(dialog).toBeVisible()
  const stop = dialog.locator('.music-hum-stop')
  await expect(stop).toBeEnabled({ timeout: 30_000 })
  // the count-in, then about two passes of the line
  await expect(dialog.locator('.music-hum-status')).toContainText('Recording', { timeout: 30_000 })
  await page.waitForTimeout(8_000)
  await stop.click()

  const insert = dialog.locator('.music-hum-insert')
  await expect(insert).toBeEnabled({ timeout: 30_000 })
  expect(await dialog.locator('.music-hum-strip rect').count()).toBeGreaterThanOrEqual(4)
  // the preview's options rewrite at once
  const notes = await dialog.locator('.music-hum-strip rect').count()
  // the Grid is the shared Select: open the list, pick the row
  await dialog.locator('[role="combobox"]').click()
  await dialog.locator('[role="option"][data-value="16"]').click()
  await dialog.locator('.music-hum-as-sung').check()
  expect(await dialog.locator('.music-hum-strip rect').count()).toBeGreaterThan(notes / 2)

  await insert.click()
  await expect(dialog).toHaveCount(0)
  await expect(undo).toBeEnabled()
  await undo.click()
  await expect(undo).toBeDisabled()
  expect(sent).toEqual([])
})

// docs/spec/music/hum.md, From an audio file
test('Melody from audio file transcribes a picked WAV as one undo step', async ({ page }) => {
  await page.goto('/')
  await page.locator('.create-card[data-kind="music"]').click()
  const root = await editor(page, 'music')
  const fromFile = root.locator('[data-command="music.melodyFromFile"]')
  await expect(fromFile).toBeVisible({ timeout: 60_000 })
  const undo = root.locator('[data-command="quick.undo"]')
  await expect(undo).toBeDisabled()
  const sent = leaks(page)

  const chooser = page.waitForEvent('filechooser')
  await fromFile.click()
  await (
    await chooser
  ).setFiles({ name: 'sung.wav', mimeType: 'audio/wav', buffer: Buffer.from(sungLine()) })
  const dialog = root.locator('.music-hum')
  await expect(dialog.locator('.music-hum-file-note')).toBeVisible()
  const insert = dialog.locator('.music-hum-insert')
  await expect(insert).toBeEnabled({ timeout: 30_000 })
  // no microphone is asked for, so nothing to record again
  await expect(dialog.locator('.music-hum-again')).toHaveCount(0)
  expect(await dialog.locator('.music-hum-strip rect').count()).toBeGreaterThanOrEqual(4)

  await insert.click()
  await expect(dialog).toHaveCount(0)
  await expect(undo).toBeEnabled()
  await undo.click()
  await expect(undo).toBeDisabled()
  expect(sent).toEqual([])
})
