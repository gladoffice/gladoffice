// SPDX-License-Identifier: Apache-2.0
// The Export dialog's video options in the bytes they write (docs/spec/video.md, 4): a video
// at 60 fps has 60 frames a second, Sound off writes no sound track, and an animated GIF at
// 15 fps holds frames of a fifteenth of a second. The files are read back with Mediabunny.
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createDocument, createPage, createShape } from '../../packages/artboard/src/utils/factory'
import { frameCount, planVideo } from '../../packages/artboard/src/export/video/plan'
import type { ArtboardDocument } from '../../packages/artboard/src/types'
import {
  dropFile,
  editor,
  fallbackFileApis,
  featureVideo,
  featureVideoOff,
  repoRoot,
} from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

test.skip(!featureVideo, featureVideoOff)
test.use({ bypassCSP: true })
test.beforeEach(({ browserName }) => {
  test.skip(
    browserName === 'webkit' && !/GIF/.test(test.info().title),
    'WebKit in Playwright cannot decode the video back',
  )
})

const MEDIABUNNY = readFileSync(
  join(repoRoot, 'node_modules/mediabunny/dist/bundles/mediabunny.min.cjs'),
  'utf8',
)

/** a 2 s video of two scenes, a square fading in over each, and a looped chime as music */
function video(): ArtboardDocument {
  const doc = createDocument({ name: 'Options video', width: 1920, height: 1080 })
  doc.kind = 'video'
  doc.pages = ['#ffffff', '#10b040'].map((fill) => {
    const page = createPage(fill)
    page.advanceAfter = 1000
    page.elements = [
      createShape({
        x: 660,
        y: 240,
        width: 600,
        height: 600,
        fill: '#e01010',
        animations: [{ effect: 'fade', duration: 1000, delay: 0, trigger: 'auto', order: 0 }],
      }),
    ]
    return page
  })
  doc.audio = [
    { id: 'm', track: 'music', src: 'chime', name: 'Chime', start: 0, duration: 2000, loop: true },
  ]
  return doc
}

async function openExport(page: Page, doc: ArtboardDocument) {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, 'Options.glad', gladBytes(doc), GLAD_MIME)
  const frame = await editor(page, 'design')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export video/ }).click()
  return frame.getByRole('dialog', { name: 'Export' })
}
type Dialog = Awaited<ReturnType<typeof openExport>>

async function exportFile(page: Page, dialog: Dialog, testInfo: TestInfo): Promise<Buffer> {
  const next = page.waitForEvent('download', { timeout: 170_000 })
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  return readFileSync(path)
}

/** the file's video frames and length, and whether it has a sound track */
async function readBack(page: Page, bytes: Buffer) {
  await page.addScriptTag({ content: MEDIABUNNY })
  return page.evaluate(async (b64) => {
    const mb = (window as unknown as { Mediabunny: typeof import('mediabunny') }).Mediabunny
    const bin = atob(b64)
    const data = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i)
    const input = new mb.Input({ source: new mb.BufferSource(data), formats: mb.ALL_FORMATS })
    const track = (await input.getPrimaryVideoTrack())!
    const stats = await track.computePacketStats()
    return {
      frames: stats.packetCount,
      duration: await input.computeDuration(),
      audio: !!(await input.getPrimaryAudioTrack()),
    }
  }, bytes.toString('base64'))
}

test('a video exported at 60 fps has 60 frames a second, with its sound', async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000)
  const doc = video()
  const dialog = await openExport(page, doc)
  await dialog.getByRole('button', { name: 'MP4', exact: true }).click()
  await dialog.getByRole('button', { name: '720p', exact: true }).click()
  await dialog.getByRole('button', { name: '60 fps', exact: true }).click()
  await expect(dialog.getByRole('checkbox', { name: 'Sound' })).toBeChecked()
  const plan = planVideo(doc, { pages: [0, 1], perPage: 3000 })
  const frames = frameCount(plan, 60)
  await expect(dialog.locator('[data-video-summary]')).toContainText(`${frames} frames`)
  const got = await readBack(page, await exportFile(page, dialog, testInfo))
  expect(got.frames).toBe(frames)
  // the picture's length is its frames; the sound ends in whole AAC packets of 21 ms after the
  // encoder's own delay, 97 packets for 2 s on a Mac (69 ms over)
  expect(Math.abs(got.duration - plan.duration / 1000)).toBeLessThan(0.1)
  expect(got.audio).toBe(true)
})

test('Sound off exports a video with no sound track', async ({ page }, testInfo) => {
  test.setTimeout(240_000)
  const doc = video()
  const dialog = await openExport(page, doc)
  await dialog.getByRole('button', { name: 'WebM', exact: true }).click()
  await dialog.getByRole('button', { name: '720p', exact: true }).click()
  await dialog.getByRole('button', { name: '30 fps', exact: true }).click()
  const sound = dialog.getByRole('checkbox', { name: 'Sound' })
  await expect(sound).toBeChecked()
  // the checkbox is visually hidden: a click on its label, as a user does
  await dialog.locator('label:has(> [data-testid="export-sound"])').click()
  await expect(sound).not.toBeChecked()
  const got = await readBack(page, await exportFile(page, dialog, testInfo))
  expect(got.frames).toBe(frameCount(planVideo(doc, { pages: [0, 1], perPage: 3000 }), 30))
  expect(got.audio).toBe(false)
})

test('an animated GIF at 15 fps holds frames a fifteenth of a second long', async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000)
  const doc = video()
  const dialog = await openExport(page, doc)
  await dialog.getByTitle('Export as Animated GIF').click()
  await dialog.getByRole('button', { name: '360p', exact: true }).click()
  await dialog.getByRole('button', { name: '15 fps', exact: true }).click()
  const bytes = await exportFile(page, dialog, testInfo)
  expect(bytes.subarray(0, 6).toString('latin1')).toBe('GIF89a')
  const delays: number[] = []
  for (let i = 0; i + 5 < bytes.length; i++)
    if (bytes[i] === 0x21 && bytes[i + 1] === 0xf9 && bytes[i + 2] === 4)
      delays.push(bytes.readUInt16LE(i + 4))
  // the fades change every frame: each frame is 1/15 s (6 or 7 cs), never the 10 fps 10 cs
  expect(Math.min(...delays)).toBeGreaterThanOrEqual(6)
  expect(Math.min(...delays)).toBeLessThanOrEqual(7)
  const plan = planVideo(doc, { pages: [0, 1], perPage: 3000 })
  expect(delays.reduce((a, b) => a + b, 0)).toBe(Math.round(plan.duration / 10))
})
