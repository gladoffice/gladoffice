// SPDX-License-Identifier: Apache-2.0
// File › Export › Stems (docs/spec/music/interchange.md, Stems): the real dialog, render Worker
// and ZIP; what the stems hold is tested in packages/music-core/tests/stems.test.ts.
import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { editor, fallbackFileApis, fileMenuItem, openFile } from './helpers'

// eight tracks of 71 seconds, rendered one after the other
const EXPORTED = { timeout: 240_000 }

async function saved(page: Page, start: () => Promise<void>) {
  const download = page.waitForEvent('download', EXPORTED)
  await start()
  const file = await download
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) }
}

/** a 16-bit WAV's samples, the two channels interleaved */
function samples(wav: Uint8Array): Int16Array {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength)
  expect([view.getUint16(22, true), view.getUint16(34, true)]).toEqual([2, 16])
  const from = wav.byteOffset + 44
  return new Int16Array(wav.buffer.slice(from, from + view.getUint32(40, true)))
}

test('the Music editor exports its tracks as stems of one length', async ({ page }) => {
  test.setTimeout(600_000)
  await fallbackFileApis(page)
  await page.goto('/')
  await openFile(page, 'fixtures/music/morning-light.gladmusic')
  const music = await editor(page, 'music')
  await expect(music.locator('.music-system svg').first()).toBeVisible({ timeout: 60_000 })

  await fileMenuItem(page, /^Stems, one file per track/, /^Export$/)
  const dialog = music.getByRole('dialog', { name: 'Export stems' })
  await expect(dialog).toContainText('compressor and limiter are left out')
  await expect(dialog.getByRole('checkbox', { name: 'Include muted tracks' })).not.toBeChecked()
  const zip = await saved(page, () => dialog.getByRole('button', { name: 'Export' }).click())
  expect(zip.name).toBe('morning-light-stems.zip')
  await expect(dialog).toHaveCount(0)
  // no failure, only what a WAV file cannot say of the song (interchange.md, Song metadata)
  await expect(music.locator('.music-message')).toHaveText(
    'The file was written without authors: the composer role of GladOffice.',
  )

  const stems = unzipSync(zip.bytes)
  expect(Object.keys(stems)).toEqual([
    '01 Melody.wav',
    '02 Low melody.wav',
    '03 Pad.wav',
    '04 Arpeggio.wav',
    '05 Bass.wav',
    '06 Kick.wav',
    '07 Snare.wav',
    '08 Hi-hat.wav',
  ])
  const mix = await saved(page, () => fileMenuItem(page, /^WAV \(16-bit\)/, /^Export$/))
  const length = samples(mix.bytes).length
  for (const [name, wav] of Object.entries(stems)) {
    const stem = samples(wav)
    expect(stem.length, name).toBe(length)
    // the track itself, not silence of the right length
    expect(
      stem.some((x) => Math.abs(x) > 300),
      name,
    ).toBe(true)
  }
})
