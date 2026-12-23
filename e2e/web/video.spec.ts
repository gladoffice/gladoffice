// SPDX-License-Identifier: Apache-2.0
// The video viewer (docs/spec/viewers.md, Video): a WebM recorded in the page from a canvas
// opens, plays, gives a frame as a PNG and saves a marked part.
import { expect, test, type Page } from '@playwright/test'
import { gifFrames } from '@gladoffice/image-editor/formats/gif-frames'
import { dropFile, fallbackFileApis, featureVideo, featureVideoOff, saveDownload } from './helpers'

test.skip(!featureVideo, featureVideoOff)

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** a two-second WebM: a canvas changing colour, recorded with MediaRecorder */
async function recordWebm(page: Page, width = 160, height = 120): Promise<Buffer> {
  const bytes = await page.evaluate(
    async ([width, height]) => {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')!
      const stream = canvas.captureStream(30)
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' })
      const chunks: Blob[] = []
      recorder.ondataavailable = (e) => chunks.push(e.data)
      const stopped = new Promise((resolve) => (recorder.onstop = resolve))
      recorder.start()
      const start = performance.now()
      await new Promise<void>((resolve) => {
        const draw = () => {
          const t = performance.now() - start
          ctx.fillStyle = `hsl(${(t / 10) % 360} 80% 50%)`
          ctx.fillRect(0, 0, width, height)
          if (t < 2000) requestAnimationFrame(draw)
          else resolve()
        }
        draw()
      })
      recorder.stop()
      await stopped
      return [...new Uint8Array(await new Blob(chunks).arrayBuffer())]
    },
    [width, height] as const,
  )
  return Buffer.from(bytes)
}

test('Save As GIF asks the width and frame rate and writes them', async ({ page }, testInfo) => {
  await page.goto('/')
  test.skip(
    !(await page.evaluate(() => 'MediaRecorder' in window)),
    'this browser cannot record the test clip',
  )
  await dropFile(page, 'wide.webm', await recordWebm(page, 640, 360), 'video/webm')
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="video"]')
  await expect(root.locator('video')).toBeVisible()
  // a part from 0.5 s to 1.5 s
  await root.locator('video').evaluate((v: HTMLVideoElement) => (v.currentTime = 0.5))
  await root.locator('[data-vv-mark="start"]').click()
  await root.locator('video').evaluate((v: HTMLVideoElement) => (v.currentTime = 1.5))
  await root.locator('[data-vv-mark="end"]').click()

  const { bytes } = await saveDownload(page, testInfo, 'wide.gif', 'gif', undefined, async (d) => {
    await expect(d.getByText('Width')).toBeVisible()
    await expect(d.getByText('Frame rate')).toBeVisible()
    // the shared Selects: open each list, click the row
    await d.locator('[data-vv-gif-width]').click()
    await page.locator('[role="option"][data-value="240"]').click()
    await d.locator('[data-vv-gif-fps]').click()
    await page.locator('[role="option"][data-value="10"]').click()
  })
  // GIF89a, 240 × 135 (the 16:9 video at the width chosen)
  expect(bytes.subarray(0, 6).toString('latin1')).toBe('GIF89a')
  expect([bytes.readUInt16LE(6), bytes.readUInt16LE(8)]).toEqual([240, 135])
  // the part's 1 s at 10 fps: at most 10 frames (identical neighbours merge), lasting 1 s
  const frames = gifFrames(new Uint8Array(bytes))
  expect(frames).not.toBeNull()
  expect(frames!.layers.length).toBeLessThanOrEqual(10)
  expect(frames!.layers.reduce((s, l) => s + (l.delay ?? 0), 0)).toBe(1000)
  // the tab stays on the original file
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('wide')
})

test('a WebM plays, grabs a frame as a PNG and saves a cut', async ({ page }, testInfo) => {
  await page.goto('/')
  // the clip is recorded in the page: Playwright's Linux WebKit has no MediaRecorder
  test.skip(
    !(await page.evaluate(() => 'MediaRecorder' in window)),
    'this browser cannot record the test clip',
  )
  await dropFile(page, 'clip.webm', await recordWebm(page), 'video/webm')
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="video"]')
  await expect(root.locator('video')).toBeVisible()

  // plays: the clock moves; slowly, as the button pressed after the clip's end plays it again
  const video = root.locator('video')
  await video.evaluate((v: HTMLVideoElement) => (v.playbackRate = 0.25))
  await root.locator('[data-vv-play]').click()
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0.3)
  await root.locator('[data-vv-play]').click()
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)

  // the frame as a PNG through the shell's export
  const download = page.waitForEvent('download')
  await root.getByRole('button', { name: 'Save frame as PNG' }).click()
  const png = await download
  const path = testInfo.outputPath('frame.png')
  await png.saveAs(path)
  expect(png.suggestedFilename()).toMatch(/^clip-.*\.png$/)

  // a part from 0.5 s to 1.5 s
  await root.locator('video').evaluate((v: HTMLVideoElement) => (v.currentTime = 0.5))
  await root.locator('[data-vv-mark="start"]').click()
  await root.locator('video').evaluate((v: HTMLVideoElement) => (v.currentTime = 1.5))
  await root.locator('[data-vv-mark="end"]').click()
  await expect(root.locator('[data-vv-part]')).toBeVisible()

  const { bytes } = await saveDownload(page, testInfo, 'cut.webm', 'webm')
  // a WebM (EBML header) shorter than the whole clip
  expect([...bytes.subarray(0, 4)]).toEqual([0x1a, 0x45, 0xdf, 0xa3])
  const seconds = await page.evaluate(
    async (data) => {
      const video = document.createElement('video')
      video.src = URL.createObjectURL(new Blob([new Uint8Array(data)], { type: 'video/webm' }))
      await new Promise((resolve) => (video.onloadedmetadata = resolve))
      if (!Number.isFinite(video.duration)) {
        video.currentTime = 1e9
        await new Promise((resolve) => (video.ontimeupdate = resolve))
      }
      return video.duration
    },
    [...bytes],
  )
  expect(seconds).toBeGreaterThan(0.5)
  expect(seconds).toBeLessThan(1.6)
  // the tab stays on the original file
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('clip')
})
