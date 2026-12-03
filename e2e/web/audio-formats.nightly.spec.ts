// SPDX-License-Identifier: Apache-2.0
// Save As M4A and Ogg Opus of a real sound, decoded back by the browser to its length and
// pitch (docs/spec/audio.md, Formats). Opus is the browser's WebCodecs encoder; AAC is the
// bundled one here, the page's own encoder being refused.
import { writeFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { writeWav } from '../../packages/audio-core/src/wav'
import { fallbackFileApis, openFile, saveDownload } from './helpers'
import { withoutNativeAac } from './helpers/without-native-aac'

// the routes that refuse AAC in Workers see each Worker script (helpers/without-native-aac.ts)
test.use({ serviceWorkers: 'block' })

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

const RATE = 48000

/** the saved sound's length and each channel's strongest test frequency */
function decoded(page: Page, bytes: Buffer) {
  return page.evaluate(
    async (data) => {
      const context = new OfflineAudioContext(1, 1, 48000)
      const buffer = await context.decodeAudioData(new Uint8Array(data).buffer)
      return {
        duration: buffer.duration,
        pitches: Array.from({ length: buffer.numberOfChannels }, (_, channel) => {
          const x = buffer.getChannelData(channel)
          const from = Math.floor(x.length / 4)
          const to = Math.floor((3 * x.length) / 4)
          const frequencies = [220, 440, 880]
          const strengths = frequencies.map((freq) => {
            const w = (2 * Math.PI * freq) / buffer.sampleRate
            let re = 0
            let im = 0
            for (let i = from; i < to; i++) {
              re += x[i]! * Math.cos(w * i)
              im -= x[i]! * Math.sin(w * i)
            }
            return Math.hypot(re, im)
          })
          return frequencies[strengths.indexOf(Math.max(...strengths))]
        }),
      }
    },
    [...bytes],
  )
}

for (const [format, title] of [
  ['m4a', 'Save As m4a writes a sound the browser decodes to its length and stereo pitches'],
  ['ogg', 'Save As ogg writes a sound the browser decodes to its length and pitch'],
] as const) {
  test(title, async ({ page }, testInfo) => {
    const tone = (frequency: number) =>
      Float32Array.from(
        { length: RATE * 2 },
        (_, i) => 0.4 * Math.sin((2 * Math.PI * frequency * i) / RATE),
      )
    const pitches = format === 'm4a' ? [440, 880] : [440, 440]
    const path = testInfo.outputPath('tone.wav')
    await writeFile(path, writeWav(pitches.map(tone), RATE))
    // M4A where neither the page's nor the encode Worker's AAC encoder takes it, as in Firefox
    // and Chromium without proprietary codecs: the bundled encoder writes it (formats.ts)
    const aac = format === 'm4a' ? await withoutNativeAac(page) : null
    await page.goto('/')
    await openFile(page, path)
    const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="audio"]')
    await expect(root.locator('canvas.au-wave')).toBeVisible()
    const { bytes } = await saveDownload(page, testInfo, `tone.${format}`, format)
    if (format === 'm4a') {
      expect(bytes.subarray(4, 8).toString('latin1')).toBe('ftyp')
      // the bundled encoder wrote it, not a browser encoder: the encode Worker refused AAC
      expect(aac!.bundledAacRan()).toBe(true)
      expect(aac!.workerRefusedAac()).toBe(true)
    } else expect(bytes.subarray(0, 4).toString('latin1')).toBe('OggS')
    const sound = await decoded(page, bytes)
    expect(sound.duration).toBeGreaterThan(1.95)
    expect(sound.duration).toBeLessThan(2.1)
    expect(sound.pitches).toEqual(pitches)
  })
}
