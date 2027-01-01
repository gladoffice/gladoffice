// SPDX-License-Identifier: Apache-2.0
// Record the screen in a video (docs/spec/video.md, 15): the screen is a drawn canvas, nothing real
// is shared.
import { expect, test } from '@playwright/test'
import { createDocument } from '../../packages/artboard/src/utils/factory'
import { GLAD_MIME, gladBytes } from './glad-file'
import { dropFile, editor, fallbackFileApis, featureVideo, featureVideoOff } from './helpers'

test.skip(!featureVideo, featureVideoOff)

/** a grey screen on which letters appear in one place, one every quarter of a second */
const drawnScreen = () =>
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getDisplayMedia: async () => {
        const canvas = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 })
        const draw = canvas.getContext('2d')!
        let ticks = 0
        setInterval(() => {
          draw.fillStyle = '#808080'
          draw.fillRect(0, 0, 1280, 720)
          draw.fillStyle = '#000000'
          for (let i = 0; i < ticks / 5; i++) draw.fillRect(900 + (i % 12) * 20, 500, 14, 24)
          ticks++
          canvas.dataset.letters = String(Math.floor(ticks / 5))
        }, 50)
        document.body.append(Object.assign(canvas, { hidden: true, id: 'drawn-screen' }))
        return canvas.captureStream(20)
      },
    },
  })

test('a recorded screen is a scene that zooms in on what changed', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'webkit', 'WebKit in Playwright cannot decode the video back')
  test.setTimeout(240_000)
  await fallbackFileApis(page)
  await page.addInitScript(drawnScreen)
  await page.goto('/')
  const doc = createDocument({ name: 'Screen', width: 1280, height: 720 })
  doc.kind = 'video'
  await dropFile(page, 'Screen.glad', gladBytes(doc), GLAD_MIME)
  const frame = await editor(page, 'design')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-screen-recording]').click()
  await frame.locator('[data-screen-record]').click()
  const stop = frame.locator('[data-recording-stop]')
  await expect(stop).toBeVisible()
  // long enough to be a place
  await expect
    .poll(async () => Number(await frame.locator('#drawn-screen').getAttribute('data-letters')))
    .toBeGreaterThan(20)
  await stop.click()
  await expect(
    frame.locator('[data-el-type="media"]:not([data-page-thumb] *, .scene-thumb *)'),
  ).toHaveCount(1)
  // the zoom is a step on the timeline
  await expect(frame.locator('[data-video-timeline] [data-keyframe]').first()).toBeVisible({
    timeout: 60_000,
  })
})
