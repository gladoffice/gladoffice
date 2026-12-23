// SPDX-License-Identifier: Apache-2.0
// Video and audio in Slides (docs/spec/editors.md, Video and audio): insert a
// clip, play it in place, set its poster and options, save as PowerPoint and reopen.
// fixtures/generated/clip.webm and tone.wav: ffmpeg test patterns (testsrc, sine).
import { expect, test } from '@playwright/test'
import { resolve } from 'node:path'
import { closeActive, editor, fallbackFileApis, openFile, repoRoot, saveDownload } from './helpers'

const blank = resolve(repoRoot, 'fixtures/blank/blank.pptx')
const clip = resolve(repoRoot, 'fixtures/generated/clip.webm')
const tone = resolve(repoRoot, 'fixtures/generated/tone.wav')

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('a video is inserted, played and saved as pptx', async ({ page }, testInfo) => {
  test.slow()
  await openFile(page, blank)
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-media-input]').setInputFiles(clip)
  const video = frame.locator('[data-el-type="media"]:not([data-page-thumb] *)')
  await expect(video).toHaveCount(1)
  // its first frame is the poster; the play button plays it in place
  await expect(video.locator('img')).toHaveAttribute('src', /^data:image\/jpeg;base64,/)
  // Loop first: the clip is short, and a slow browser (WebKit) saw it end and go back to its
  // poster before a Loop pressed while it played
  await frame.locator('[data-command="toolbar.media.Loop"]').click()
  await video.locator('[data-media-play]').click()
  await expect(video.locator('video')).toBeVisible()
  await expect
    .poll(() => video.locator('video').evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  // the playing video loops
  await expect
    .poll(() => video.locator('video').evaluate((v: HTMLVideoElement) => v.loop))
    .toBe(true)
  await frame.locator('[data-command="toolbar.media.Start automatically in a show"]').click()

  // an audio clip too
  await frame.locator('[data-media-input]').setInputFiles(tone)
  await expect(frame.locator('[data-el-type="media"]:not([data-page-thumb] *)')).toHaveCount(2)

  const saved = await saveDownload(page, testInfo, 'media.pptx')
  const { unzipSync, strFromU8 } = await import('fflate')
  const zip = unzipSync(new Uint8Array(saved.bytes))
  expect(Object.keys(zip).filter((n) => /^ppt\/media\/media\d+\.(webm|wav)$/.test(n))).toHaveLength(
    2,
  )
  const slide = strFromU8(zip['ppt/slides/slide1.xml']!)
  expect(slide).toContain('<a:videoFile')
  expect(slide).toContain('<a:audioFile')
  // Loop is the clip's repeat, and Start automatically a play command with the slide
  expect(slide).toContain('repeatCount="indefinite"')
  expect(slide).toMatch(/cmd="playFrom\(/)

  await closeActive(page)
  await openFile(page, saved.path)
  const reopened = await editor(page, 'slides')
  const back = reopened.locator('[data-el-type="media"]:not([data-page-thumb] *)')
  await expect(back).toHaveCount(2)
  await expect(back.first().locator('[data-media-play]')).toBeVisible()
})
