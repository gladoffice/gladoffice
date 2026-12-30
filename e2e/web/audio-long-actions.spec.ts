// SPDX-License-Identifier: Apache-2.0
// The Audio editor's long actions show their step or share done and Cancel stops them,
// leaving the sound and the undo history as they were (docs/spec/audio.md, Long actions).
import { writeFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { encodeFlacFile } from '../../packages/audio-core/src/flac'
import { writeWav } from '../../packages/audio-core/src/wav'
import { fallbackFileApis, openFile } from './helpers'

const RATE = 44100

/** a tone of this many seconds, mono */
const tone = (seconds: number) =>
  Float32Array.from(
    { length: RATE * seconds },
    (_, i) => 0.4 * Math.sin((2 * Math.PI * 440 * i) / RATE),
  )

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  // the browser's decoder answers only once the test lets it: decoding runs off the main
  // thread, where CPU throttling does not reach, so the order of events is held this way
  await page.addInitScript(() => {
    const decode = BaseAudioContext.prototype.decodeAudioData
    const gate = window as unknown as { releaseDecoder?: () => void; decoderHeld?: boolean }
    const released = new Promise<void>((resolve) => (gate.releaseDecoder = resolve))
    BaseAudioContext.prototype.decodeAudioData = async function (this: BaseAudioContext, data) {
      gate.decoderHeld = true
      await released
      return decode.call(this, data)
    }
  })
  await page.goto('/')
})

/** the Audio tab's page editor, once it shows its File row */
async function audioEditor(page: Page) {
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="audio"]')
  await expect(root.locator('.gladoffice-file-menu-trigger')).toBeVisible({ timeout: 60_000 })
  return root
}

test('an audio effect shows its share done and Cancel leaves the sound and undo unchanged', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'CPU throttling is a Chromium CDP call')
  test.setTimeout(240_000)
  const path = testInfo.outputPath('long.wav')
  // a WAV our own reader opens: the decoder gate is not involved
  await writeFile(path, writeWav([tone(240)], RATE))
  await openFile(page, path)
  const root = await audioEditor(page)
  const undo = root.getByRole('button', { name: 'Undo', exact: true })
  await expect(undo).toBeDisabled()
  const cdp = await page.context().newCDPSession(page)
  // slowed down, the effect runs long enough to be cancelled
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })
  try {
    await root.locator('[data-au-effects]').click()
    await root.getByRole('menuitem', { name: 'Tempo', exact: true }).click()
    const dialog = root.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Apply', exact: true }).click()
    const status = root.locator('.au-live[role="status"] .au-status')
    await expect(status).toHaveText(/^Applying Tempo… \d+\s?%$/, { timeout: 60_000 })
    // the dialog in front says the same
    await expect(dialog.locator('.gladoffice-dialog-primary')).toHaveText(
      /^Applying Tempo… \d+\s?%$/,
    )
    // the growing share moves the button: a click would wait for it to rest until the effect is done
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).press('Enter')
    await expect(dialog).toHaveCount(0)
    await expect(status).toHaveCount(0)
  } finally {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }).catch(() => {})
    await cdp.detach().catch(() => {})
  }
  // no undo step, no error, and the tab has nothing to save
  await page.waitForTimeout(1000)
  await expect(undo).toBeDisabled()
  await expect(root.getByRole('alert')).toHaveCount(0)
  await expect(root.getByRole('button', { name: 'Cancel', exact: true })).toHaveCount(0)
})

test('Import shows Decoding… and Cancel adds no track', async ({ page }, testInfo) => {
  const path = testInfo.outputPath('take.flac')
  await writeFile(path, encodeFlacFile([tone(2)], RATE))
  const root = await (async () => {
    await page.locator('.create-card.audio').click()
    return audioEditor(page)
  })()
  await expect(root.locator('.au-track')).toHaveCount(1)
  const chooser = page.waitForEvent('filechooser')
  await root.getByRole('button', { name: 'Import audio', exact: true }).click()
  await (await chooser).setFiles(path)
  const status = root.locator('.au-live[role="status"] .au-status')
  await expect(status).toHaveText('Decoding…')
  await expect
    .poll(() => page.evaluate(() => (window as { decoderHeld?: boolean }).decoderHeld))
    .toBe(true)
  await root.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(status).toHaveCount(0)
  // the decoder answers after all: its sound is dropped
  await page.evaluate(() => (window as { releaseDecoder?: () => void }).releaseDecoder?.())
  await page.waitForTimeout(500)
  await expect(root.locator('.au-track')).toHaveCount(1)
  await expect(root.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
  await expect(root.getByRole('alert')).toHaveCount(0)
})

test('opening a FLAC shows Decoding… and Cancel leaves the panel with Try again', async ({
  page,
}, testInfo) => {
  const path = testInfo.outputPath('take.flac')
  await writeFile(path, encodeFlacFile([tone(2)], RATE))
  await openFile(page, path)
  const panel = page.locator('.editor-panel:not([hidden])')
  const opening = panel.getByRole('status').filter({ hasText: 'Decoding…' })
  await expect(opening).toBeVisible()
  await panel.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(panel.getByText('Opening take.flac was cancelled.')).toBeVisible()
  // Try again decodes it again and opens it
  await page.evaluate(() => (window as { releaseDecoder?: () => void }).releaseDecoder?.())
  await panel.getByRole('button', { name: 'Try again', exact: true }).click()
  const root = await audioEditor(page)
  await expect(root.locator('.au-track')).toHaveCount(1)
})
