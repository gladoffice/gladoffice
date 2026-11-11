// SPDX-License-Identifier: Apache-2.0
// The Audio editor (docs/spec/audio.md): a new document from Home, and a WAV that opens,
// loses a part, gets it back with Undo and saves as FLAC that the browser decodes.
import { writeFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { writeWav } from '../../packages/audio-core/src/wav'
import { fallbackFileApis, openFile, saveDownload } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** the Audio tab's page editor, once it shows its File row */
async function audioEditor(page: Page) {
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="audio"]')
  await expect(root).toBeVisible()
  await expect(root.locator('.gladoffice-file-menu-trigger')).toBeVisible()
  return root
}

test("Home's Audio card opens an empty editor", async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'New Audio', exact: true }).click()
  const root = await audioEditor(page)
  await expect(root.locator('.au-track')).toHaveCount(1)
  await expect(root.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
  await expect(root.locator('.au-time')).toHaveText('0:00.000')
})

test('a WAV opens, cuts a part, undoes and saves as FLAC', async ({ page }, testInfo) => {
  const rate = 44100
  const tone = Float32Array.from(
    { length: rate * 2 },
    (_, i) => 0.4 * Math.sin((2 * Math.PI * 440 * i) / rate),
  )
  const path = testInfo.outputPath('tone.wav')
  await writeFile(path, writeWav([tone, tone], rate))
  await page.goto('/')
  await openFile(page, path)
  const root = await audioEditor(page)
  const wave = root.locator('canvas.au-wave')
  const box = (await wave.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height / 2, { steps: 5 })
  await page.mouse.up()
  const undo = root.getByRole('button', { name: 'Undo', exact: true })
  await expect(undo).toBeDisabled()
  await root.getByRole('button', { name: 'Cut', exact: true }).click()
  await expect(undo).toBeEnabled()
  await undo.click()
  await expect(root.getByRole('button', { name: 'Redo', exact: true })).toBeEnabled()
  const { bytes } = await saveDownload(page, testInfo, 'tone.flac', 'flac')
  expect(bytes.subarray(0, 4).toString('latin1')).toBe('fLaC')
  // the browser decodes it to the whole two seconds
  const seconds = await page.evaluate(
    async (data) => {
      const context = new OfflineAudioContext(1, 1, 44100)
      return (await context.decodeAudioData(new Uint8Array(data).buffer)).duration
    },
    [...bytes],
  )
  expect(seconds).toBeCloseTo(2, 2)
})
