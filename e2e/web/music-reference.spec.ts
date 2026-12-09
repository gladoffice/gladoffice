// SPDX-License-Identifier: Apache-2.0
// The reference recording (docs/spec/music/reference.md): added from a file, moved against the
// bars, exported alone, aligned to bar 1 and as long as the score.
import { expect, test, type Page } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import { editor, fallbackFileApis, fileMenuItem, openFile } from './helpers'

const sample = 'fixtures/music/morning-light.gladmusic'
const RATE = 44_100

/** A mono 16-bit WAV: one second of silence, then half scale to the end. */
function stepWav(seconds: number): Buffer {
  const frames = seconds * RATE
  const out = Buffer.alloc(44 + frames * 2)
  out.write('RIFF', 0)
  out.writeUInt32LE(36 + frames * 2, 4)
  out.write('WAVEfmt ', 8)
  out.writeUInt32LE(16, 16)
  out.writeUInt16LE(1, 20)
  out.writeUInt16LE(1, 22)
  out.writeUInt32LE(RATE, 24)
  out.writeUInt32LE(RATE * 2, 28)
  out.writeUInt16LE(2, 32)
  out.writeUInt16LE(16, 34)
  out.write('data', 36)
  out.writeUInt32LE(frames * 2, 40)
  for (let i = RATE; i < frames; i++) out.writeInt16LE(16384, 44 + i * 2)
  return out
}

/** File › Export ▸ one of the reference choices, then WAV (16-bit); the file's bytes. */
async function exportWav(page: Page, choice: RegExp, path: string): Promise<Buffer> {
  const frame = await editor(page, 'music')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export$/ }).click()
  await frame.getByRole('menuitemcheckbox', { name: choice }).click()
  const download = page.waitForEvent('download')
  await fileMenuItem(page, /^WAV \(16-bit\)/, /^Export$/)
  await (await download).saveAs(path)
  return readFile(path)
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test("reference audio: add a WAV, set the offset, export reference only at the score's length", async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000)
  await openFile(page, sample)
  const music = await editor(page, 'music')
  await expect(music.locator('.music-render-state')).toHaveText('Ready', { timeout: 120_000 })

  const take = testInfo.outputPath('take.wav')
  await writeFile(take, stepWav(4))
  const chooser = page.waitForEvent('filechooser')
  await fileMenuItem(page, /^Add reference audio/)
  await (await chooser).setFiles(take)
  const wave = music.locator('.music-reference [role="slider"]')
  await expect(wave).toBeVisible({ timeout: 30_000 })

  // bar 1 one second into the recording: twenty steps of 50 ms
  await wave.focus()
  for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowLeft')
  await expect(wave).toHaveAttribute('aria-valuenow', '1000')

  const score = await exportWav(page, /score only/, testInfo.outputPath('score.wav'))
  const alone = await exportWav(page, /reference only/, testInfo.outputPath('reference.wav'))
  // as long as the score's export, stereo, from bar 1: the second of silence trimmed
  expect(alone.readUInt32LE(40)).toBe(score.readUInt32LE(40))
  expect(alone.readUInt16LE(22)).toBe(2)
  expect(Math.abs(alone.readInt16LE(44) - 16384)).toBeLessThan(64)
  expect(Math.abs(alone.readInt16LE(46) - 16384)).toBeLessThan(64)
  // the recording ends three seconds after bar 1: silence after it
  expect(alone.readInt16LE(44 + 4 * (4 * RATE))).toBe(0)
})
