// SPDX-License-Identifier: Apache-2.0
// The Audio editor's Beta effects (docs/spec/audio.md, More effects): each from the Effects
// menu through its dialog, checked by the sound the editor saves, then undone.
import { writeFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test'
import { readWav, writeWav } from '../../packages/audio-core/src/wav'
import { fallbackFileApis, openFile, saveDownload } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

const RATE = 44100

/** a WAV of two seconds of a stereo tone at `amp`, opened in an Audio tab */
async function openTone(page: Page, testInfo: TestInfo, name: string, amp: number) {
  const tone = Float32Array.from(
    { length: RATE * 2 },
    (_, i) => amp * Math.sin((2 * Math.PI * 440 * i) / RATE),
  )
  const path = testInfo.outputPath(name)
  await writeFile(path, writeWav([tone, tone.slice()], RATE))
  await page.goto('/')
  await openFile(page, path)
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="audio"]')
  await expect(root.locator('.gladoffice-file-menu-trigger')).toBeVisible()
  return root
}

/** Effects › `name`, its fields filled in order, then Apply */
async function applyEffect(root: Locator, name: string, values: number[]) {
  await root.locator('[data-au-effects]').click()
  await root.getByRole('menuitem', { name, exact: true }).click()
  const dialog = root.getByRole('dialog', { name })
  const fields = dialog.locator('input[data-command^="dialog.effect.param."]')
  for (const [i, value] of values.entries()) await fields.nth(i).fill(String(value))
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(dialog).toHaveCount(0)
}

const peakOf = (bytes: Buffer) =>
  Math.max(...readWav(bytes).channels.map((c) => c.reduce((m, x) => Math.max(m, Math.abs(x)), 0)))

test('the Limiter from the Effects menu applies and undoes', async ({ page }, testInfo) => {
  const root = await openTone(page, testInfo, 'loud.wav', 0.9)
  // Input gain, Ceiling, Release
  await applyEffect(root, 'Limiter', [0, -6, 50])
  const { bytes } = await saveDownload(page, testInfo, 'loud.wav', 'wav')
  expect(peakOf(bytes)).toBeLessThanOrEqual(10 ** (-6 / 20) + 1e-3)
  const undo = root.getByRole('button', { name: 'Undo', exact: true })
  await undo.click()
  await expect(undo).toBeDisabled()
})

test('Reverb and Echo from the Effects menu apply and undo', async ({ page }, testInfo) => {
  const root = await openTone(page, testInfo, 'room.wav', 0.3)
  const undo = root.getByRole('button', { name: 'Undo', exact: true })
  // Room size, Damping, Mix
  await applyEffect(root, 'Reverb', [80, 50, 40])
  await expect(undo).toBeEnabled()
  // Delay, Decay
  await applyEffect(root, 'Echo', [0.25, 50])
  const { bytes } = await saveDownload(page, testInfo, 'room.wav', 'wav')
  expect(peakOf(bytes)).toBeGreaterThan(0.3)
  await undo.click()
  await undo.click()
  await expect(undo).toBeDisabled()
})

test('De-click and the filters from the Effects menu apply and undo', async ({
  page,
}, testInfo) => {
  const root = await openTone(page, testInfo, 'clicks.wav', 0.3)
  const undo = root.getByRole('button', { name: 'Undo', exact: true })
  // Sensitivity, Longest click
  await applyEffect(root, 'De-click', [10, 2])
  // Cutoff, Slope: the 440 Hz tone sits well inside both
  await applyEffect(root, 'High-pass filter', [100, 24])
  await applyEffect(root, 'Low-pass filter', [4000, 24])
  const { bytes } = await saveDownload(page, testInfo, 'clicks.wav', 'wav')
  expect(peakOf(bytes)).toBeGreaterThan(0.25)
  for (let i = 0; i < 3; i++) await undo.click()
  await expect(undo).toBeDisabled()
})

test('Swap, Balance, Change speed and Volume envelope from the Effects menu apply and undo', async ({
  page,
}, testInfo) => {
  const root = await openTone(page, testInfo, 'speed.wav', 0.5)
  const undo = root.getByRole('button', { name: 'Undo', exact: true })
  const playback = root.getByRole('toolbar', { name: 'Playback' })
  await applyEffect(root, 'Swap left and right', [])
  await applyEffect(root, 'Balance', [-50])
  // Start gain, End gain
  await applyEffect(root, 'Volume envelope', [0, -12])
  // twice as fast: half the length
  await applyEffect(root, 'Change speed', [200])
  await expect(playback).toContainText('Length 0:01.000')
  for (let i = 0; i < 4; i++) await undo.click()
  await expect(playback).toContainText('Length 0:02.000')
  await expect(undo).toBeDisabled()
})

test('a label added at the selection is renamed, saved in the WAV and exported as a range', async ({
  page,
}, testInfo) => {
  const root = await openTone(page, testInfo, 'talk.wav', 0.3)
  const wave = (await root.locator('canvas.au-wave').boundingBox())!
  await page.mouse.move(wave.x + wave.width * 0.25, wave.y + wave.height / 2)
  await page.mouse.down()
  await page.mouse.move(wave.x + wave.width * 0.5, wave.y + wave.height / 2, { steps: 5 })
  await page.mouse.up()
  await root.locator('[data-command="menu.edit"]').click()
  await root.locator('[data-command="toolbar.addLabel"]').click()
  const field = root.locator('.au-label-field')
  await expect(field).toBeFocused()
  await field.fill('Intro')
  await field.press('Enter')
  await expect(root.locator('.au-label')).toHaveText('Intro')
  const { bytes } = await saveDownload(page, testInfo, 'talk.wav', 'wav')
  expect(bytes.includes(Buffer.from('cue '))).toBe(true)
  expect(bytes.includes(Buffer.from('Intro'))).toBe(true)
  const zip = page.waitForEvent('download')
  await root.locator('[data-command="menu.edit"]').click()
  await root.locator('[data-command="toolbar.exportLabels"]').click()
  expect((await zip).suggestedFilename()).toBe('talk labels.zip')
})
