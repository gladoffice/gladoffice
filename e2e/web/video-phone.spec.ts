// SPDX-License-Identifier: Apache-2.0
// A video on a phone (docs/spec/video.md, 3, Hit areas and Phone layout): at 390 px with
// touch, every transport control is on screen, the page is no wider than the window, and the
// frame takes most of the width while the timeline's tracks open as a sheet.
import { expect, test } from '@playwright/test'
import { createDocument, createPage } from '../../packages/artboard/src/utils/factory'
import { createMedia } from '../../packages/artboard/src/media/media'
import type { ArtboardDocument } from '../../packages/artboard/src/types'
import { dropFile, editor, fallbackFileApis, featureVideo, featureVideoOff } from './helpers'

test.skip(!featureVideo, featureVideoOff)

const WIDTH = 390

test.use({ viewport: { width: WIDTH, height: 844 }, hasTouch: true, isMobile: true })

test.beforeEach(({ browserName }) => {
  test.skip(browserName !== 'chromium', 'touch emulation: Chromium')
})

function video(): ArtboardDocument {
  const doc = createDocument({ name: 'Phone video', width: 1920, height: 1080 })
  doc.kind = 'video'
  const page = createPage('#ffffff')
  page.advanceAfter = 8000
  page.elements = [
    {
      ...createMedia({ kind: 'audio', src: 'data:audio/wav;base64,AA==', mimeType: 'audio/wav' }),
      id: 'clip',
      time: { start: 0, end: 6000 },
    },
  ]
  doc.pages = [page]
  return doc
}

test('every transport control is on screen on a 390 px phone', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const doc = video()
  await dropFile(
    page,
    'Phone video.glad',
    Buffer.from(JSON.stringify(doc)),
    'application/vnd.gladoffice+json',
  )
  const frame = await editor(page, 'design')
  const timeline = frame.locator('[data-video-timeline]')
  await expect(timeline).toBeVisible()
  // the tracks open as a sheet on a phone
  await timeline.getByRole('button', { name: 'Show timeline' }).click()
  // a clip selected: Split shows in the transport bar too
  await timeline.locator('[data-time-bar="clip"]').click()
  const transport = timeline.locator('[data-transport]')
  await expect(transport.locator('[data-split]')).toBeVisible()
  await expect(transport.locator('[data-timeline-fit]')).toBeVisible()
  // the editor frame's left edge on the page: the controls' boxes are in page px
  const controls = transport.locator('button:visible, input:visible')
  expect(await controls.count()).toBeGreaterThan(8)
  for (const control of await controls.all()) {
    const box = (await control.boundingBox())!
    const name = (await control.getAttribute('aria-label')) ?? (await control.getAttribute('title'))
    expect(box.x, `${name} starts on screen`).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width, `${name} ends on screen`).toBeLessThanOrEqual(WIDTH + 0.5)
  }
  // the clock on one line
  const clock = (await transport.locator('[data-clock]').boundingBox())!
  expect(clock.height).toBeLessThan(24)
  // neither the editor's document nor the page is wider than the window
  expect(await frame.locator('html').evaluate((h) => h.scrollWidth)).toBeLessThanOrEqual(WIDTH)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(WIDTH)
  // scene blocks are a touch target
  const block = (await timeline.locator('.scene').first().boundingBox())!
  expect(block.height).toBeGreaterThanOrEqual(44)
})

test('on a 390 px phone the frame takes most of the width', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(
    page,
    'Phone video.glad',
    Buffer.from(JSON.stringify(video())),
    'application/vnd.gladoffice+json',
  )
  const frame = await editor(page, 'design')
  const timeline = frame.locator('[data-video-timeline]')
  await expect(timeline).toBeVisible()
  // the timeline is its transport bar: the canvas keeps the height
  await expect(timeline.getByRole('group', { name: 'Tracks' })).toHaveCount(0)
  const scene = (await frame.locator('.artboard-page-shell').first().boundingBox())!
  expect(scene.width).toBeGreaterThan(WIDTH * 0.8)
  // the tracks open over the canvas, which keeps its size
  await timeline.getByRole('button', { name: 'Show timeline' }).click()
  await expect(timeline.locator('[data-timeline-sheet]')).toBeVisible()
  const after = (await frame.locator('.artboard-page-shell').first().boundingBox())!
  expect(after.width).toBeCloseTo(scene.width, 0)
  await timeline.getByRole('button', { name: 'Hide timeline' }).click()
  await expect(timeline.locator('[data-timeline-sheet]')).toHaveCount(0)
})
