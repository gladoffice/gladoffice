// SPDX-License-Identifier: Apache-2.0
// The video viewer's Save As MP4 read back (docs/spec/viewers.md, Video › Save As): the
// file plays in the browser with the marked part's length and the video's picture.
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import {
  dropFile,
  fallbackFileApis,
  featureVideo,
  featureVideoOff,
  repoRoot,
  saveDownload,
} from './helpers'
import { withoutNativeAac } from './helpers/without-native-aac'

test.skip(!featureVideo, featureVideoOff)
// the routes that refuse AAC in Workers see each Worker script (helpers/without-native-aac.ts)
test.use({ serviceWorkers: 'block' })
test.setTimeout(180_000)
test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('Save As MP4 of a part plays back with that length and the picture', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  const clip = await readFile(resolve(repoRoot, 'fixtures/generated/clip.webm'))
  await dropFile(page, 'clip.webm', clip, 'video/webm')
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="video"]')
  const video = root.locator('video')
  await expect(video).toBeVisible()
  const size = await video.evaluate((v: HTMLVideoElement) => [v.videoWidth, v.videoHeight])
  // where the browser encodes no MP4, Save As does not offer it (formats.test)
  const encodes = await page.evaluate(
    async () =>
      typeof VideoEncoder !== 'undefined' &&
      (await VideoEncoder.isConfigSupported({ codec: 'avc1.42001f', width: 320, height: 240 }))
        .supported === true,
  )
  test.skip(!encodes, 'this browser encodes no MP4')
  await video.evaluate((v: HTMLVideoElement) => (v.currentTime = 0.2))
  await root.locator('[data-vv-mark="start"]').click()
  await video.evaluate((v: HTMLVideoElement) => (v.currentTime = 0.8))
  await root.locator('[data-vv-mark="end"]').click()
  const { bytes } = await saveDownload(page, testInfo, 'clip.mp4', 'mp4')
  // an ISO BMFF file: an ftyp box first
  expect(bytes.subarray(4, 8).toString('latin1')).toBe('ftyp')
  const played = await page.evaluate(
    async (data) => {
      const v = document.createElement('video')
      v.muted = true
      v.src = URL.createObjectURL(new Blob([new Uint8Array(data)], { type: 'video/mp4' }))
      await new Promise((done, fail) => {
        v.onloadeddata = done
        v.onerror = () => fail(new Error('the MP4 does not play'))
      })
      return { duration: v.duration, width: v.videoWidth, height: v.videoHeight }
    },
    [...bytes],
  )
  // the part from 0.2 s to 0.8 s of the one-second clip (10 frames a second)
  expect(played.duration).toBeGreaterThan(0.45)
  expect(played.duration).toBeLessThan(0.75)
  expect([played.width, played.height]).toEqual(size)
})

test('Save As MP4 writes AAC sound, with the bundled encoder where the browser has none', async ({
  page,
}, testInfo) => {
  // the browser's AAC encoder refuses, as in Firefox and Chromium without proprietary codecs:
  // the bundled one writes the sound (docs/spec/video.md, 4)
  const aac = await withoutNativeAac(page)
  await page.goto('/')
  // VP9 and mono 48 kHz Opus (e2e/fixtures/conversion-matrix/make/viewers.sh)
  const clip = await readFile(resolve(repoRoot, 'e2e/fixtures/conversion-matrix/viewers/clip.webm'))
  await dropFile(page, 'sound.webm', clip, 'video/webm')
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="video"]')
  await expect(root.locator('video')).toBeVisible()
  const mp4 = await page.evaluate(
    async () =>
      typeof VideoEncoder !== 'undefined' &&
      VideoEncoder.isConfigSupported({ codec: 'avc1.42001f', width: 320, height: 240 }).then(
        (r) => r.supported === true,
        () => false,
      ),
  )
  test.skip(!mp4, 'this browser encodes no MP4')
  // re-encoding needs the Opus decoded; a browser that cannot copies it as Opus (never drops it)
  const decodes = await page.evaluate(
    async () =>
      typeof AudioDecoder !== 'undefined' &&
      AudioDecoder.isConfigSupported({
        codec: 'opus',
        sampleRate: 48000,
        numberOfChannels: 1,
      }).then(
        (r) => r.supported === true,
        () => false,
      ),
  )
  const { bytes } = await saveDownload(page, testInfo, 'sound.mp4', 'mp4')
  expect(bytes.subarray(4, 8).toString('latin1')).toBe('ftyp')
  // the sound track's sample entry: mp4a (AAC) by the bundled encoder; Opus only when the
  // browser cannot decode the source's Opus
  const entry = bytes.includes('mp4a') ? 'aac' : bytes.includes('Opus') ? 'opus' : 'none'
  expect(entry).toBe(decodes ? 'aac' : 'opus')
  expect(aac.bundledAacRan()).toBe(decodes)
})
